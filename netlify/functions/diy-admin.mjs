// Tania, Nov 28: owner-gated read of the diy-starter analytics counters (see diy-track.mjs), for
// her backoffice dashboard (diy-starter/admin.html) -- same Google-sign-in owner check used across
// her other admin pages (verifyOwner from lib/auth.mjs), nothing public about this one.
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS, verifyOwner } from "../lib/auth.mjs";
import { readChatStats } from "../lib/chat-privacy.mjs";
// Tania, Dec 3 2026: don't show her test/fake sessions (555 numbers, @example.com) in the stuck
// list -- those aren't real people to call, they're QA runs. Same check Sentinel itself uses to
// refuse fake contact info going forward; this just also keeps old test sessions out of the list.
import { checkPhone, checkEmail } from "../lib/contact-check.mjs";
import { sessionProgress } from "../lib/diy-session.mjs";

const store = () => getStore({ name: "diy-analytics", consistency: "strong" });
const diyStore = () => getStore({ name: "sentinel-diy", consistency: "strong" });
const KEY = "counts";

// Tania, Dec 3 2026: "is there a way that we can get the person who started building with sentinel
// at 50% their information to find out if we can help them" -- someone who gave Sentinel their
// business name, phone/email etc but never reached "approved" or paid still has a real session
// sitting in Blobs (sentinel-builder.mjs writes it as they go), kept for 90 days before
// purgeOldSessions() in chat-privacy.mjs quietly deletes it (Tania's own Dec 1 rule: an abandoned
// chat doesn't live forever). This reads those still-alive, not-yet-converted sessions that DO have
// a phone or email on file -- nothing new is collected, this just surfaces what Sentinel already
// has before it ages out, so Tania can reach out herself. "progress" is a rough count of the build
// questions answered (business name, color, graphics choice, contact info, delivery choice), not an
// exact percentage.
async function stuckSessions() {
  const st = diyStore();
  const { blobs } = await st.list({ prefix: "sess/" });
  const out = [];
  for (const b of (blobs || [])) {
    const s = await st.get(b.key, { type: "json" }).catch(() => null);
    if (!s || !s.fields) continue;
    const f = s.fields;
    const converted = !!(s.approved || s.leadQueued || (s.payLink && s.payLink.paid));
    if (converted) continue; // already a real lead in WorkPilot -- that's the right home for it, not this list
    if (!f.phone && !f.email) continue; // nothing to reach them with
    const realPhone = f.phone ? checkPhone(f.phone).ok : false;
    const realEmail = f.email ? (await checkEmail(f.email, { dnsCheck: false })).ok : false;
    if (!realPhone && !realEmail) continue; // both look fake (test data, QA runs) -- not a real lead
    out.push({
      businessName: f.businessName || "(no business name yet)", phone: f.phone || "", email: f.email || "",
      percent: sessionProgress(f), deliveryChoice: f.deliveryChoice || "", createdAt: s.createdAt || "", updatedAt: s.updatedAt || ""
    });
  }
  out.sort((a, b) => b.percent - a.percent || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return out.slice(0, 200);
}

// Tania, Dec 26 2026: every Yes/No on the compliance banners, newest first. Never purged.
async function complianceAnswers() {
  const st = diyStore();
  const { blobs } = await st.list({ prefix: "compliance/" });
  const out = [];
  for (const b of (blobs || [])) { const r = await st.get(b.key, { type: "json" }).catch(() => null); if (r && !r.founderTest) out.push(r); }
  return out.sort((a, b) => String(b.answeredAt).localeCompare(String(a.answeredAt)));
}

export default async (req, context) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  try { await verifyOwner(req); } catch (e) { return reply(403, { error: "Not authorized." }, origin); }

  let body; try { body = await req.json(); } catch (e) { body = {}; }
  if (body.action === "stuck") {
    try { return reply(200, { sessions: await stuckSessions() }, origin); }
    catch (e) { return reply(500, { error: "Couldn't read sessions just now." }, origin); }
  }
  if (body.action === "compliance") {
    try { return reply(200, { answers: await complianceAnswers() }, origin); }
    catch (e) { return reply(500, { error: "Couldn't read the answers just now." }, origin); }
  }
  if (body.action !== "stats") return reply(400, { error: "Unknown action." }, origin);

  const cur = (await store().get(KEY, { type: "json" })) || { visit: 0, landingPage: 0, analysis: 0, compliance: 0 };
  // Tania, Dec 1 2026: "i need to know when people actually talk to them, questions they asked, no need
  // for name of viewer, just so i have a number of people actually communicating with them." chats is a
  // per-bot message count; questions are those messages with every identifying detail stripped out
  // before storage (see lib/chat-privacy.mjs), newest first, dated to the day only.
  let chats = {}, questions = [];
  try { const cs = await readChatStats(store()); chats = cs.counts || {}; questions = cs.questions || []; } catch (e) {}
  return reply(200, {
    visit: cur.visit || 0,
    landingPage: cur.landingPage || 0,
    analysis: cur.analysis || 0,
    compliance: cur.compliance || 0,
    since: cur.since || null,
    updatedAt: cur.updatedAt || null,
    chats,
    questions
  }, origin);
};
