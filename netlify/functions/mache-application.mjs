// Mache Aytien Global business application (Tania, Dec 18 2026). Public POST from the application page (GitHub Pages); owner-only {action:"list"}.
// Saves the application, emails Tania, drops a note into Dispatch's chat (green dot) and counts it in the visitor numbers. Not scheduled.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { verifyOwner } from "../lib/auth.mjs";
import { store as vsStore } from "../lib/central.mjs";
import { sanitizeCal, callScript } from "../lib/cal.mjs";
import { WATCH_KIND } from "../lib/sentinell-watch.mjs";
import { cleanApplication, applicationNote, applicationEmail } from "../lib/mache-application.mjs";
import { logActivity } from "../lib/activity-stats.mjs";

const ORIGINS = ["https://taniad2169.github.io"];
const TO = "thewebswann@gmail.com";
const cors = (o) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization", "Vary": "Origin", "Cache-Control": "no-store"
});
const reply = (st, body, o) => new Response(JSON.stringify(body), { status: st, headers: { "Content-Type": "application/json", ...cors(o) } });

async function emailTania(rec) {
  try {
    const vs = vsStore();
    const cal = sanitizeCal(await vs.get("calendar", { type: "json" })), secret = await vs.get("cal-secret");
    if (!cal.scriptUrl || !secret) return false;
    const r = await callScript(cal, secret, { action: "mail", to: TO, subject: "New Mache Aytien Global application: " + rec.businessName, html: applicationEmail(rec), fromName: "Mache Aytien Global" });
    return !!(r && r.ok);
  } catch (e) { return false; }
}

export default async (req, context) => {
  const o = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, o);
  let b; try { const t = await req.text(); if (t.length > 4000) return reply(413, { error: "Too big." }, o); b = JSON.parse(t); } catch (e) { return reply(400, { error: "Bad request." }, o); }
  const s = getStore({ name: "mache-applications", consistency: "strong" });

  if (b && b.action === "list") { // owner only
    try { await verifyOwner(req); } catch (e) { return reply(401, { error: "Please sign in with Google again." }, o); }
    return reply(200, { applications: (await s.get("requests", { type: "json" })) || [] }, o);
  }

  if (!ORIGINS.includes(o)) return reply(403, { error: "Not allowed from this page." }, o);
  const r = cleanApplication(b, Date.now(), crypto.randomUUID());
  if (r.honeypot) return reply(200, { ok: true }, o); // a bot filled the hidden field: pretend it worked
  if (r.error) return reply(400, { error: r.error }, o);
  const rec = r.rec;

  try { // per-connection cap so a script cannot flood the list or Dispatch's chat; real applicants never come close
    const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "unknown";
    const key = "rl/" + crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16) + "/" + new Date().toISOString().slice(0, 13);
    const n = (await s.get(key, { type: "json" })) || 0;
    if (n >= 10) return reply(200, { ok: true }, o);
    await s.setJSON(key, n + 1);
  } catch (e) { /* if the counter is unavailable, still take the application */ }

  const list = (await s.get("requests", { type: "json" })) || [];
  const dupe = list.find((x) => x.email === rec.email && x.businessName === rec.businessName && Date.now() - x.at < 24 * 3600e3);
  if (dupe) return reply(200, { ok: true }, o); // a double tap: they still get the payment step, we do not list it twice
  list.unshift(rec);
  await s.setJSON("requests", list.slice(0, 2000));

  const emailed = await emailTania(rec);
  await logActivity("mache_application", rec.id);
  try {
    const ts = getStore({ name: "team", consistency: "strong" });
    const chat = (await ts.get("chat-dispatch", { type: "json" })) || [];
    chat.push({ id: Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5), at: new Date().toISOString(), role: "assistant", kind: WATCH_KIND, from: "mache", ev: "application", sid: rec.id, text: applicationNote(rec) });
    await ts.setJSON("chat-dispatch", chat.slice(-500));
  } catch (e) { /* a missed note must never fail the application, which is already saved */ }
  return reply(200, { ok: true, emailed }, o);
};
