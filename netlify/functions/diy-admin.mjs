// Tania, Nov 28: owner-gated read of the diy-starter analytics counters (see diy-track.mjs), for
// her backoffice dashboard (diy-starter/admin.html) -- same Google-sign-in owner check used across
// her other admin pages (verifyOwner from lib/auth.mjs), nothing public about this one.
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS, verifyOwner } from "../lib/auth.mjs";
import { readChatStats } from "../lib/chat-privacy.mjs";

const store = () => getStore({ name: "diy-analytics", consistency: "strong" });
const KEY = "counts";

export default async (req, context) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  try { await verifyOwner(req); } catch (e) { return reply(403, { error: "Not authorized." }, origin); }

  let body; try { body = await req.json(); } catch (e) { body = {}; }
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
