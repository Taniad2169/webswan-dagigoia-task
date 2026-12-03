// Tania, Dec 2 2026: "is there a way we can monitor how many people on the webswan talked to Rachel" --
// owner-gated read of how many calls Rachel (and her outbound twin, rachelout) actually had this billing
// cycle. Reuses the SAME ledger voice-usage.mjs already keeps synced every 30 min on weekdays for the
// budget page (netlify/lib/budget.mjs) -- no new Cartesia calls, no new storage, nothing extra for Netlify
// to bill. "Talked to Rachel" = calls Cartesia marked answered (a real back-and-forth), separate from
// voicemail and unanswered so the number isn't inflated by rings nobody picked up.
// Dec 3 2026: "is there a way you can make me recognize which one was from the webswan, WSMN or WD" --
// Rachel's one real number is shared on purpose across all three brands, so there's no "which website"
// field to read. Closest honest answer: what the call was actually ABOUT, read from the transcript by
// budget.mjs's topicOf() and stored on each call as .topic ("wsmn" / "wd" / "ws" / unclassified). Broken
// out below so it's never presented as "which site they called from" -- only "what they talked about."
import { reply, cors, ALLOWED_ORIGINS, verifyOwner } from "../lib/auth.mjs";
import { budgetStore, loadBudget } from "../lib/budget.mjs";

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  try { await verifyOwner(req); } catch (e) { return reply(403, { error: "Not authorized." }, origin); }

  let body; try { body = await req.json(); } catch (e) { body = {}; }
  if (body.action !== "stats") return reply(400, { error: "Unknown action." }, origin);

  const { ledger } = await loadBudget(budgetStore());
  const blank = () => ({ total: 0, answered: 0, voicemail: 0, unanswered: 0, booked: 0, inProgress: 0, topics: { wsmn: 0, wd: 0, ws: 0, unclear: 0 } });
  const by = { rachel: blank(), rachelout: blank() };
  for (const c of Object.values(ledger.calls || {})) {
    const row = by[c.agent]; if (!row) continue;
    row.total++;
    if (!c.done) { row.inProgress++; continue; }
    if (c.outcome && row[c.outcome] !== undefined) row[c.outcome]++;
    if (c.booked) row.booked++;
    if (c.outcome === "answered") row.topics[c.topic && row.topics[c.topic] !== undefined ? c.topic : "unclear"]++;
  }
  return reply(200, { cycle: ledger.cycle, syncedAt: ledger.syncedAt || 0, rachel: by.rachel, rachelout: by.rachelout }, origin);
};
