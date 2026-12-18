// Count-only tracker for the public WebSwan games (spell.html puzzle + compliance-quiz.html), Dec 9 2026.
// The pages POST {event, game, level, score}; this saves counts and drops a short note into Dispatch's chat so his
// WorkPilot button shows the green dot. No IP, name, email or cookie is read or stored. There is NO public read:
// the only way to see numbers is Dispatch's note, or the owner-only "stats" action below.
// Not a scheduled function: it runs only when somebody actually plays.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { verifyOwner } from "../lib/auth.mjs";
import { handlePing, handleQuizAction, blankState } from "../lib/game-tracker.mjs";
import { logActivity } from "../lib/activity-stats.mjs";
const LEDGER = { game_open: "puzzle_open", game_play: "puzzle_play", game_win: "puzzle_win", quiz_start: "quiz_start", quiz_done: "quiz_done" };

const ORIGINS = ["https://taniad2169.github.io", "https://webswandigitalsolutions.com", "https://www.webswandigitalsolutions.com"];
const cors = (o) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization", "Vary": "Origin", "Cache-Control": "no-store"
});
const reply = (st, body, o) => new Response(JSON.stringify(body), { status: st, headers: { "Content-Type": "application/json", ...cors(o) } });
const trackerStore = () => getStore({ name: "game-tracker", consistency: "strong" });
// Same blob store the team function reads Dispatch's chat from (lib/team.mjs teamStore). Opened here directly so a visitor's ping
// does not have to load the whole team module with every agent's brain.
const teamStore = () => getStore({ name: "team", consistency: "strong" });

export default async (req) => {
  const o = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, o);
  // The pages send text/plain (no CORS preflight), so read the body as text and parse it ourselves.
  let b; try { const t = await req.text(); if (t.length > 600) return reply(413, { error: "Too big." }, o); b = JSON.parse(t); } catch (e) { return reply(400, { error: "Bad request." }, o); }

  if (b && b.action === "stats") { // owner only
    try { await verifyOwner(req); } catch (e) { return reply(401, { error: "Please sign in with Google again." }, o); }
    return reply(200, Object.assign({}, (await trackerStore().get("state", { type: "json" })) || blankState(), { claims: ((await trackerStore().get("claims", { type: "json" })) || { claims: [] }).claims }), o);
  }

  if (!ORIGINS.includes(o)) return reply(403, { error: "Not allowed from this page." }, o);
  const s = trackerStore(), ts = teamStore();
  const io = {
    getState: () => s.get("state", { type: "json" }), setState: (x) => s.setJSON("state", x),
    getChat: async () => (await ts.get("chat-dispatch", { type: "json" })) || [], setChat: (x) => ts.setJSON("chat-dispatch", x)
  };
  if (b && (b.action === "quiz_spots" || b.action === "quiz_claim")) {
    try {
      const qio = {
        getClaims: () => s.get("claims", { type: "json" }), setClaims: (x) => s.setJSON("claims", x),
        getChat: io.getChat, setChat: io.setChat
      };
      const r = await handleQuizAction(b, Date.now(), qio, () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5));
      return reply(r.status, r.body, o);
    } catch (e) { return reply(500, { error: "We could not save that just now. Please try again in a minute." }, o); }
  }
  try {
    const r = await handlePing(b, Date.now(), io, () => Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5));
    if (r.body && r.body.counted && LEDGER[b.event]) await logActivity(LEDGER[b.event], null, b.game); // Dec 18 2026: per-day/hour ledger Dispatch and Sentinel read back
    return reply(r.status, r.body, o);
  } catch (e) { return reply(200, { ok: true, counted: false }, o); } // never show a visitor an error for a counter
};
