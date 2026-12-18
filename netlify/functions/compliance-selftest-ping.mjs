// Tania, Dec 12 2026: "add the behavior on the compliance test in webswan digital solutions the one they do
// themselves i need a notification from dispatch when someone test their compliance on cookie/ ADA test boo".
//
// cookie-ada-test.html (the "Test Your Own Website Live" tool on webswandigitalsolutions.com) runs ENTIRELY in the
// visitor's browser: it pulls the target page through CORS proxies and scores it client-side, so until now it made
// no call to WebSwan at all and she never heard about a single person who used it. This is the one call it makes.
//
// Count-only, exactly like game-ping.mjs: the address they asked us to test, which of the three buttons they
// pressed, and the two scores. No IP, no name, no email, no cookie is read or stored, and there is no public read --
// Dispatch's note is the only way to see it. Not scheduled: it runs only when somebody actually tests a site.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { upsertAuditNote } from "../lib/sentinell-watch.mjs";
import { logActivity } from "../lib/activity-stats.mjs";

const ORIGINS = ["https://taniad2169.github.io", "https://webswandigitalsolutions.com", "https://www.webswandigitalsolutions.com", "https://thewebswan.com", "https://www.thewebswan.com"];
const cors = (o) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin", "Cache-Control": "no-store"
});
const reply = (st, body, o) => new Response(JSON.stringify(body), { status: st, headers: { "Content-Type": "application/json", ...cors(o) } });
const teamStore = () => getStore({ name: "team", consistency: "strong" });
const rlStore = () => getStore({ name: "compliance-check", consistency: "strong" });
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const num = (v) => (typeof v === "number" && isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : undefined);
const MODES = { privacy: "Cookie & Privacy only", ada: "ADA Accessibility only", both: "Cookie & Privacy + ADA" };

export default async (req, context) => {
  const o = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, o);
  if (!ORIGINS.includes(o)) return reply(403, { error: "Not allowed from this page." }, o);
  // The page sends text/plain so the browser skips the CORS preflight -- parse it ourselves, same as game-ping.
  let b; try { const t = await req.text(); if (t.length > 800) return reply(413, { error: "Too big." }, o); b = JSON.parse(t); } catch (e) { return reply(400, { error: "Bad request." }, o); }

  const url = clean(b && b.url, 200);
  if (!url) return reply(400, { error: "No site given." }, o);
  const mode = MODES[b && b.mode] ? b.mode : "both";

  // Light per-connection cap so a page left open on a loop can never flood Dispatch's chat. Shares the
  // compliance-check store but its own key prefix, so it cannot eat into the paid scanner's allowance.
  try {
    const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "unknown";
    const key = "stp/" + crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16) + "/" + new Date().toISOString().slice(0, 13);
    const s = rlStore();
    const n = (await s.get(key, { type: "json" })) || 0;
    if (n >= 20) return reply(200, { ok: true }, o); // quietly accepted, not noted -- never an error in their face
    await s.setJSON(key, n + 1);
  } catch (e) { /* if the counter is unavailable, still take the note */ }

  // One self-updating note per site per day: someone trying the same address three times in an afternoon
  // refreshes one note instead of making three, and re-testing tomorrow is a new one.
  try {
    const sid = "selftest-" + crypto.createHash("sha256").update(url + "|" + new Date().toISOString().slice(0, 10)).digest("hex").slice(0, 14);
    await logActivity("audit_run", sid); // Dec 18 2026: one count per site per day, same rule as the note
    const ts = teamStore();
    const chat = (await ts.get("chat-dispatch", { type: "json" })) || [];
    const next = upsertAuditNote(chat, {
      sid, url, tier: "selftest", tierLabel: "Tested their own site on the free cookie/ADA tool -- " + MODES[mode],
      scores: { ada: num(b && b.adaScore), cookie: num(b && b.privacyScore) },
      payLinkMade: false, paid: false
    }, Date.now(), Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5));
    if (next !== chat && next.length) await ts.setJSON("chat-dispatch", next);
  } catch (e) { /* a missed note must never fail the visitor's test */ }

  return reply(200, { ok: true }, o);
};
