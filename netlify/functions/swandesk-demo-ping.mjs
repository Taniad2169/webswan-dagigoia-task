// Called once each time a SwanDesk AI demo page opens (Dec 17 2026). Not a scheduled function: it runs only when somebody opens a demo.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { handleDemoPing } from "../lib/swandesk-demo.mjs";

const ORIGINS = ["https://swandesk-ai-demo.netlify.app", "https://taniad2169.github.io"];
const cors = (o) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin", "Cache-Control": "no-store"
});
const reply = (st, body, o) => new Response(JSON.stringify(body), { status: st, headers: { "Content-Type": "application/json", ...cors(o) } });

export default async (req) => {
  const o = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, o);
  if (!ORIGINS.includes(o)) return reply(403, { error: "Not allowed from this page." }, o);
  let b; try { const t = await req.text(); if (t.length > 300) return reply(413, { ok: false }, o); b = JSON.parse(t); } catch (e) { return reply(400, { ok: false }, o); }
  try {
    const demo = getStore({ name: "swandesk-demo", consistency: "strong" }), team = getStore({ name: "team", consistency: "strong" });
    const r = await handleDemoPing(b, Date.now(), {
      getRec: (id) => demo.get("demo-" + id, { type: "json" }), setRec: (id, x) => demo.setJSON("demo-" + id, x),
      getChat: async () => (await team.get("chat-dispatch", { type: "json" })) || [], setChat: (x) => team.setJSON("chat-dispatch", x)
    }, Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5));
    return reply(r.status, r.body, o);
  } catch (e) { return reply(200, { ok: true, counted: false }, o); } // never show a visitor an error for a counter
};
