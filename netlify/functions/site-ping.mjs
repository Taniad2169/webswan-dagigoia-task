// Count-only visit tracker for Tania's public sites (Dec 21 2026). The WSMN directory (ads.webswanmedianetwork.com) POSTs
// {site, sid, page} once per visitor per day; this adds it to the shared activity ledger and drops one merged note into
// Dispatch's chat so his WorkPilot button shows the green dot. No IP, name, email or cookie is read or stored, no public read.
// Not a scheduled function: it runs only when somebody actually visits.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { recordActivity } from "../lib/activity-stats.mjs";
import { cleanVisit, isBot, siteNoticeText, upsertSiteNotice } from "../lib/site-visits.mjs";
const SITES = { wsmn: { origins: ["https://ads.webswanmedianetwork.com"], src: "wsmn_visit", label: "WSMN directory (ads.webswanmedianetwork.com)" } };
const ALL_ORIGINS = Object.values(SITES).flatMap((s) => s.origins);
const cors = (o) => ({ "Access-Control-Allow-Origin": ALL_ORIGINS.includes(o) ? o : ALL_ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin", "Cache-Control": "no-store" });
const reply = (st, body, o) => new Response(JSON.stringify(body), { status: st, headers: { "Content-Type": "application/json", ...cors(o) } });
export default async (req) => {
  const o = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, o);
  if (!ALL_ORIGINS.includes(o)) return reply(403, { error: "Not allowed from this page." }, o);
  let v; try { const t = await req.text(); if (t.length > 400) return reply(413, { error: "Too big." }, o); v = cleanVisit(JSON.parse(t)); } catch (e) { return reply(400, { error: "Bad request." }, o); }
  const site = v && SITES[v.site];
  if (!site || !site.origins.includes(o)) return reply(400, { error: "Bad request." }, o);
  if (isBot(req.headers.get("user-agent"))) return reply(200, { ok: true, counted: false }, o); // crawlers and link previews never count
  try {
    const now = Date.now(), st = getStore({ name: "activity-stats", consistency: "strong" }), ts = getStore({ name: "team", consistency: "strong" });
    const r = recordActivity(await st.get("ledger", { type: "json" }), site.src, now, v.sid);
    if (!r.counted) return reply(200, { ok: true, counted: false }, o);
    await st.setJSON("ledger", r.state);
    try { // the count is saved; a missed note is not worth failing the page
      const id = Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5);
      await ts.setJSON("chat-dispatch", upsertSiteNotice((await ts.get("chat-dispatch", { type: "json" })) || [], siteNoticeText(r.state, site.src, site.label, now, v.page), now, id, v.site));
    } catch (e) { /* best-effort */ }
    return reply(200, { ok: true, counted: true }, o);
  } catch (e) { return reply(200, { ok: true, counted: false }, o); } // never show a visitor an error for a counter
};
