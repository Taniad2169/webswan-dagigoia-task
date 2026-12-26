// Runway AI video for Tania's Video Maker (Dec 25 2026): animate a photo (gen4_turbo, about 5 cents a second) or make a video from
// words (seedance2_5, about $1.50 for 5 seconds). Owner-only (her two Google accounts), a daily cap, and the Runway key stays in
// Netlify as RUNWAYML_API_SECRET -- until it is added, this answers with a plain "add the key" message and calls nothing.
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS } from "../lib/auth.mjs";
import { verifyAnyOwner } from "../lib/photo-edit.mjs";
import { RUNWAY_BASE, RUNWAY_VERSION, buildRunwayRequest, readRunwayTask } from "../lib/runway.mjs";

const DAILY_CAP = () => Math.max(1, parseInt(process.env.RUNWAY_DAILY || "10", 10) || 10);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
const headers = (key) => ({ "Content-Type": "application/json", Authorization: "Bearer " + key, "X-Runway-Version": RUNWAY_VERSION });

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  try { await verifyAnyOwner((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")); } catch (e) { return reply(401, { error: "Please sign in again." }, origin); }
  let b; try { b = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }
  const key = process.env.RUNWAYML_API_SECRET || "";
  if (!key) return reply(503, { error: "Runway is not connected yet: add your Runway API key in Netlify (site webswan-billing) as RUNWAYML_API_SECRET, and buy a few credits at dev.runway.com." }, origin);

  if (b.action === "status") {
    const id = String(b.id || "").replace(/[^\w-]/g, "").slice(0, 80);
    if (!id) return reply(400, { error: "Missing video id." }, origin);
    const r = await fetch(RUNWAY_BASE + "/v1/tasks/" + id, { headers: headers(key) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return reply(502, { error: "Runway: " + String((j && (j.error || j.message)) || r.status).slice(0, 200) }, origin);
    return reply(200, readRunwayTask(j), origin);
  }

  if (b.action !== "start") return reply(400, { error: "Unknown action." }, origin);
  let reqb; try { reqb = buildRunwayRequest({ mode: b.mode, prompt: b.prompt, shape: b.shape, secs: b.secs, imageDataUri: b.image }); } catch (e) { return reply(400, { error: e.message }, origin); }
  const st = getStore({ name: "runway-usage", consistency: "strong" }), k = "day/" + today();
  let used = 0; try { used = ((await st.get(k, { type: "json" })) || {}).n || 0; } catch (e) { /* best-effort counter */ }
  if (used >= DAILY_CAP()) return reply(429, { error: "That's today's limit of " + DAILY_CAP() + " Runway videos. It resets tomorrow." }, origin);
  const r = await fetch(RUNWAY_BASE + reqb.path, { method: "POST", headers: headers(key), body: JSON.stringify(reqb.body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id) return reply(502, { error: "Runway: " + String((j && (j.error || j.message)) || ("error " + r.status)).slice(0, 240) }, origin);
  try { await st.setJSON(k, { n: used + 1, last: new Date().toISOString() }); } catch (e) {}
  return reply(200, { ok: true, id: j.id, estimate: reqb.estimate, left: DAILY_CAP() - used - 1 }, origin);
};
