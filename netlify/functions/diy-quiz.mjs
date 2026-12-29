// DIY Website Quiz (Tania, Dec 28 2026). Public game; the answer key and results are for Tania only.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS, verifyOwner } from "../lib/auth.mjs";
import * as quiz from "../lib/quiz-core.mjs";
import { logActivity } from "../lib/activity-stats.mjs";
import { sanitizeCal, callScript } from "../lib/cal.mjs";

const store = () => getStore({ name: "diy-quiz", consistency: "strong" });

async function queueForWorkPilot(person, waiting) {
  const st = getStore({ name: "rosie-leads", consistency: "strong" });
  const idx = ((await st.get("lq-index", { type: "json" })) || []).filter((x) => x.status === "pending" || Date.now() - new Date(x.at).getTime() < 14 * 86400000);
  idx.push({
    id: "qz" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex"), kind: "create", at: new Date().toISOString(),
    status: "pending", by: "diy-quiz", name: person.business || person.name, phone: "", email: person.email,
    comment: "DIY website quiz " + (waiting ? "WAITING LIST (spots were full)" : "player") + ": " + person.name + ", " + person.business + ".",
    dropdown: "call back"
  });
  await st.setJSON("lq-index", idx.slice(-500));
}

// A note in Aleksander's (Dispatch) chat lights his green dot in WorkPilot ("game-claim" is a kind WorkPilot already
// watches). Players who get a spot also email Tania; the waiting list does not, so it cannot flood her inbox.
async function tellDispatch(kind, person) {
  let text;
  try {
    text = quiz.dispatchNote(kind, person, await quiz.status(store()));
    const ts = getStore({ name: "team", consistency: "strong" });
    const h = (await ts.get("chat-dispatch", { type: "json" })) || [];
    h.push({ id: "diyq" + Date.now().toString(36) + crypto.randomBytes(3).toString("hex"), at: new Date().toISOString(), role: "assistant", kind: "game-claim", from: "tracker", text });
    await ts.setJSON("chat-dispatch", h.slice(-500));
  } catch (e) { /* the game still works if the note fails */ }
  if (kind !== "start" || !text) return;
  try {
    const vs = getStore({ name: "voice-studio", consistency: "strong" });
    const cal = sanitizeCal(await vs.get("calendar", { type: "json" })), secret = await vs.get("cal-secret");
    if (!cal.scriptUrl || !secret) return;
    const to = String(process.env.RACHEL_NOTIFY_EMAIL || "thewebswann@gmail.com").trim();
    const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    await callScript(cal, secret, { action: "mail", to, subject: text.includes("ALL SPOTS ARE TAKEN") ? "DIY Challenge: all spots are taken" : "DIY Challenge: someone is playing", html: "<p style=\"font-family:Arial,sans-serif\">" + safe + "</p>", fromName: "WebSwan DIY Challenge" });
  } catch (e) { /* the note in Dispatch is still there */ }
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  let b; try { b = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }
  const out = (r) => reply(r.error ? 400 : 200, r, origin);
  try {
    if (b.action === "status") return out(await quiz.status(store()));
    if (b.action === "start") {
      if (b.website) return out({ error: "Not allowed." }); // honeypot
      const ip = String(req.headers.get("x-nf-client-connection-ip") || "").trim();
      const r = await quiz.start(store(), b, ip);
      if (r.person) {
        try { await queueForWorkPilot(r.person, !!r.full); } catch (e) {}
        await tellDispatch(r.full ? "wait" : "start", r.person);
        if (!r.full) await logActivity("diy_quiz_play");
        delete r.person;
      }
      return out(r);
    }
    if (b.action === "submit") {
      const r = await quiz.submit(store(), b);
      if (r.person) { await tellDispatch("done", r.person); await logActivity("diy_quiz_done"); delete r.person; }
      return out(r);
    }
    if (b.action === "set_key" || b.action === "results" || b.action === "make_codes" || b.action === "test_code") {
      try { await verifyOwner(req); } catch (e) { return reply(401, { error: "Only Tania can do that." }, origin); }
      if (b.action === "set_key") return out(await quiz.setKey(store(), b.key));
      if (b.action === "test_code") return out(await quiz.testCode(store(), b.email));
      return out(b.action === "results" ? await quiz.results(store(), Date.now(), b.month) : await quiz.makeCodes(store(), b.month));
    }
    return reply(400, { error: "Unknown action." }, origin);
  } catch (e) { return reply(502, { error: "The game had a problem. Please try again." }, origin); }
};
