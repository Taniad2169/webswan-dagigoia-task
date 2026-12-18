// Tania, Dec 12 2026: "did you check to make sure that dispatch will be able to give me notification when someone
// interact with sentinel when someone interact with rachel on all 3 websites and ads.webswanmedia". Checked: no --
// rachel-bot.js (the shared RachelBot widget on thewebswan.com, webswandigitalsolutions.com and
// ads.webswanmedianetwork.com) never called home at all. A plain chat never did, and even the "book an appointment"
// form only ever emailed Tania through Formspree -- WorkPilot/Dispatch never heard about either one.
//
// rachel-bot.js is explicitly documented as sending nothing a visitor types anywhere. This endpoint keeps that
// promise: a "chat" ping carries only the site and page URL (presence only, never their question); a "booking"
// ping carries exactly what the visitor already knowingly typed into the booking form and is already emailing to
// Tania via Formspree -- this just gives that same, already-consented submission a WorkPilot/Dispatch trace too.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { upsertRachelNote } from "../lib/sentinell-watch.mjs";
import { logActivity } from "../lib/activity-stats.mjs";

const ORIGINS = [
  "https://taniad2169.github.io",
  "https://webswandigitalsolutions.com", "https://www.webswandigitalsolutions.com",
  "https://thewebswan.com", "https://www.thewebswan.com",
  "https://ads.webswanmedianetwork.com", "https://www.ads.webswanmedianetwork.com",
];
const cors = (o) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin", "Cache-Control": "no-store"
});
const reply = (st, body, o) => new Response(JSON.stringify(body), { status: st, headers: { "Content-Type": "application/json", ...cors(o) } });
const teamStore = () => getStore({ name: "team", consistency: "strong" });
const rlStore = () => getStore({ name: "compliance-check", consistency: "strong" }); // shared cap store, own key prefix below
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

export default async (req, context) => {
  const o = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, o);
  if (!ORIGINS.includes(o)) return reply(403, { error: "Not allowed from this page." }, o);
  // text/plain so the browser skips the CORS preflight, same as compliance-selftest-ping and game-ping.
  let b; try { const t = await req.text(); if (t.length > 1200) return reply(413, { error: "Too big." }, o); b = JSON.parse(t); } catch (e) { return reply(400, { error: "Bad request." }, o); }

  const kind = b && b.kind === "booking" ? "booking" : "chat";
  const sidIn = clean(b && b.sid, 80);
  if (!sidIn) return reply(400, { error: "No session id." }, o);
  const brand = clean(b && b.brand, 90);
  const page = clean(b && b.page, 200);
  if (!brand && !page) return reply(400, { error: "No site given." }, o);

  // Per-connection cap, shared store/key-space pattern with the other free-tool pings -- its own prefix so it can
  // never eat into the paid Sentinel scanner's allowance.
  try {
    const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "unknown";
    const key = "rcp/" + crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16) + "/" + new Date().toISOString().slice(0, 13);
    const s = rlStore();
    const n = (await s.get(key, { type: "json" })) || 0;
    if (n >= 30) return reply(200, { ok: true }, o); // quietly accepted, not noted
    await s.setJSON(key, n + 1);
  } catch (e) { /* if the counter is unavailable, still take the note */ }

  try {
    // A chat ping is one self-updating note per visitor per day (so a multi-question conversation refreshes one
    // note, not one per message). A booking ping is a distinct lead event each time -- its own id, never merged.
    const sid = kind === "chat"
      ? "rachel-" + crypto.createHash("sha256").update(sidIn + "|" + new Date().toISOString().slice(0, 10)).digest("hex").slice(0, 14)
      : "rachel-book-" + crypto.randomBytes(8).toString("hex");
    await logActivity("rachel", sid); // Dec 18 2026: chat = once per visitor per day, a booking always counts
    const ts = teamStore();
    const chat = (await ts.get("chat-dispatch", { type: "json" })) || [];
    const snap = kind === "booking"
      ? { sid, kind, brand, page, who: [clean(b && b.name, 80), clean(b && b.business, 120)].filter(Boolean).join(" -- "), phone: clean(b && b.phone, 25), subject: clean(b && b.subject, 100) }
      : { sid, kind, brand, page };
    const next = upsertRachelNote(chat, snap, Date.now(), Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5));
    if (next !== chat && next.length) await ts.setJSON("chat-dispatch", next);
  } catch (e) { /* a missed note must never fail the visitor's chat or their booking */ }

  return reply(200, { ok: true }, o);
};
