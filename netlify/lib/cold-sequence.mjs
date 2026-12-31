// Tania, Dec 31 2026, her words: "as far as Tatiana is concerned since she is the one and only email marketing agent i need her to prepare the email
// draft in my gmail then 3 days later send a follow up, 5 days after another follow up, and after that particular lead i need her to let Mariska know
// she completed the task, 3 emails for these leads, then i can take it from there, rather than sending them to jenna george rebecca to call but it needs
// to be automated." She chose: drafts for her to send (not auto-send), follow-up 1 on day 3 and follow-up 2 five days after that (day 8).
// She also asked for the agents to be TRAINED to send on their own like Marblism's Stan ("he would send them and let me know"). Code below does NOT send:
// it saves each follow-up as a Gmail draft on the right day. Sending on its own is a separate switch she has not turned on.
//
// How it works (the same shape as the 3-day audit follow-up Eva already runs, and it rides the morning job, so there is no new schedule):
//  1. Tatiana writes email 1 AND both follow-ups together and records them with ((SEQUENCE: ...)). Eva saves email 1 as a draft (logged on the Cold email list).
//  2. The morning job notices when Tania has SENT email 1 (Gmail Sent mail, the same check the Cold email list uses). Day 3 starts from that send.
//  3. Before every draft it reads replies from that address (Stan's five kinds): positive or neutral -> stop and tell Mariska it is Tania's turn;
//     not interested -> stop; unsubscribe -> stop and block that address for good; out of office -> pause 7 days; bounce -> stop.
//  4. Day 3: follow-up 1 is saved as a Gmail draft. Day 8 (and at least 5 days after follow-up 1): follow-up 2. Then Mariska is told the 3 emails are done.
// Nothing here sends mail, places a call, or hands the lead to Jenna, George or Rebecca.
import { getStore } from "@netlify/blobs";
import { crmRefreshSent } from "./cold-crm.mjs";
import { brandedEmailHtml, emailKind } from "./email-layout.mjs";

export const SEQ_KEY = "cold-seq", BLOCK_KEY = "cold-blocked";
export const F1_DAYS = 3, F2_DAYS = 8, F2_GAP_DAYS = 5, OOO_PAUSE_DAYS = 7, FOLLOWUPS_PER_RUN = 15, SEQ_MAX = 300;
const store = () => getStore({ name: "team", consistency: "strong" });
export const defaultSeqStore = {
  get: async () => { try { const v = await store().get(SEQ_KEY, { type: "json" }); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } },
  set: async (m) => { await store().setJSON(SEQ_KEY, m); }
};
export const defaultBlockStore = {
  get: async () => { try { const v = await store().get(BLOCK_KEY, { type: "json" }); return Array.isArray(v) ? v : []; } catch (e) { return []; } },
  set: async (l) => { await store().setJSON(BLOCK_KEY, l); }
};
const norm = (v) => String(v == null ? "" : v).trim().toLowerCase();
const clip = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const EMAIL_RE = /^[\w.+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const TOOL_ARTIFACT = /<\s*\/?\s*\|*\s*(?:function_calls|invoke|tool_call|tool_use|dsml|antml|think)\b|\|\s*\|\s*[A-Za-z_]+\s*\|\s*\||\(\(\s*[A-Z]{3,}:/i;

export async function isBlocked(to, store2 = defaultBlockStore) {
  try { return (await store2.get()).includes(norm(to)); } catch (e) { return false; }
}

// "((SEQUENCE: to | follow-up 1 subject | follow-up 1 text | follow-up 2 subject | follow-up 2 text))" -> a checked entry, or the reason it was refused.
export function parseSequence(raw) {
  const parts = String(raw || "").split("|").map((x) => x.trim());
  if (parts.length !== 5) return { ok: false, why: "A follow-up plan needs exactly 5 parts (the address, then a subject and text for follow-up 1 and for follow-up 2), so nothing was saved." };
  const to = norm(parts[0]);
  if (!EMAIL_RE.test(to)) return { ok: false, why: "\"" + clip(parts[0], 80) + "\" isn't a valid email address, so no follow-ups were saved." };
  const f1 = { subject: clip(parts[1], 200), body: clip(parts[2], 3000) }, f2 = { subject: clip(parts[3], 200), body: clip(parts[4], 3000) };
  for (const [n, f] of [[1, f1], [2, f2]]) {
    if (!f.subject || f.body.length < 20) return { ok: false, why: "Follow-up " + n + " for " + to + " needs a subject and a real text, so nothing was saved." };
    if (TOOL_ARTIFACT.test(f.subject) || TOOL_ARTIFACT.test(f.body)) return { ok: false, why: "Follow-up " + n + " for " + to + " had leftover internal markup in it, so nothing was saved." };
  }
  if (f1.body === f2.body) return { ok: false, why: "The two follow-ups for " + to + " were the same text. Each follow-up has to add something new, so nothing was saved." };
  return { ok: true, entry: { to, f1, f2 } };
}

// Pure: add (or replace, while still waiting) the plan for one address.
export function addSequence(map, entry, blocked = [], info = {}, now = new Date()) {
  const m = Object.assign({}, map || {});
  if ((blocked || []).includes(entry.to)) return { map: m, ok: false, why: entry.to + " asked not to be contacted (or bounced), so no sequence was saved." };
  const old = m[entry.to];
  if (old && ["f1", "done"].includes(old.state)) return { map: m, ok: false, why: "The follow-ups for " + entry.to + " already started, so I did not change them." };
  if (!old && Object.keys(m).length >= SEQ_MAX) return { map: m, ok: false, why: "The follow-up list is full." };
  m[entry.to] = { to: entry.to, name: clip(info.name, 120), company: clip(info.company, 160), f1: entry.f1, f2: entry.f2, at: now.toISOString(), state: "waiting" };
  return { map: m, ok: true };
}

// Stan's five reply kinds (read from Marblism's help page, Dec 31 2026), plus bounce. Pure: text in, a kind out.
export function classifyReply(e) {
  const from = norm(e && e.from), subj = norm(e && e.subject), text = subj + " " + norm(e && e.snippet);
  if (/mailer-daemon|postmaster/.test(from) || /undeliverable|delivery status notification|delivery failure|returned mail|failure notice/.test(subj)) return "bounce";
  if (/out of (the )?office|automatic reply|auto-?reply|autoreply|on vacation|away from (the )?office|on leave until|i am currently away/.test(text)) return "ooo";
  if (/\bunsubscribe\b|remove me|take me off|stop (emailing|sending|contacting)|do not (contact|email)|don'?t (contact|email)|opt[- ]?out/.test(text)) return "unsubscribe";
  if (/not interested|no thanks|no thank you|not a (good )?fit|not looking|we(?:'re| are) all set|please don'?t|already (have|use|work with)/.test(text)) return "not_interested";
  if (/\b(yes|interested|sounds good|let'?s (talk|chat|schedule|set)|call me|tell me more|send (me )?(more|info|details)|how much|pricing|price|available|book|schedule|when can|what time|demo|appointment)\b/.test(text)) return "positive";
  return "neutral";
}
const PRIORITY = ["unsubscribe", "not_interested", "bounce", "positive", "neutral", "ooo"];
export const strongestReply = (kinds) => PRIORITY.find((k) => (kinds || []).includes(k)) || "";

const paragraphs = (body) => body.split(/\n{2,}/).map((p) => "<p>" + p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>") + "</p>").join("");
const day = (d) => new Date(d).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" });
const who = (e) => e.name || e.company || e.to;

// The morning job. Everything it needs is passed in, so it can be tested without Gmail or the clock.
export async function runColdSequences({ crmStore, seqStore = defaultSeqStore, blockStore = defaultBlockStore, scriptCall, tellMariska, now = new Date(), maxDrafts = FOLLOWUPS_PER_RUN, refreshMax = 40 }) {
  const out = { drafted: 0, completed: 0, replied: 0, stopped: 0, paused: 0, failed: 0, waiting: 0 };
  const seq = await seqStore.get();
  const live = Object.values(seq).filter((e) => !["done", "replied", "stopped"].includes(e.state));
  if (!live.length) return out;
  let rows = await crmStore.get();
  const ref = await crmRefreshSent(rows, scriptCall, { max: refreshMax, now });
  if (ref.changed) { rows = ref.rows; await crmStore.set(rows); }
  const lines = [], drafts = [], done = [];
  for (const e of live) {
    if (e.state === "paused" || e.pausedUntil) { if (e.pausedUntil && now < Date.parse(e.pausedUntil)) { out.paused++; continue; } }
    const row = rows.find((r) => norm(r.to) === e.to && r.status === "sent" && r.sentAt);
    if (!row) { out.waiting++; continue; }
    const sent = Date.parse(row.sentAt), age = (now - sent) / 864e5;
    // 1. replies first, so a follow-up never goes to someone who already answered
    let kinds = [], snippet = "";
    try {
      const res = await scriptCall({ action: "inbox", query: "from:" + e.to + " newer_than:" + (Math.ceil(age) + 1) + "d", max: 5 });
      const em = (res && Array.isArray(res.emails)) ? res.emails : [];
      kinds = em.map(classifyReply); const top = em.find((x) => classifyReply(x) === strongestReply(kinds)); snippet = clip((top && (top.snippet || top.subject)) || "", 140);
    } catch (err) { out.failed++; continue; }
    const k = strongestReply(kinds);
    if (k === "unsubscribe") { e.state = "stopped"; e.note = "unsubscribed"; out.stopped++; try { const b = await blockStore.get(); if (!b.includes(e.to)) { b.push(e.to); await blockStore.set(b); } } catch (er) { /* the stop still stands */ } lines.push("🛑 " + who(e) + " asked to stop. I stopped their follow-ups and blocked " + e.to + " for good."); continue; }
    if (k === "not_interested") { e.state = "stopped"; e.note = "not interested"; out.stopped++; lines.push("🚫 " + who(e) + " said no thanks. I stopped their follow-ups."); continue; }
    if (k === "bounce") { e.state = "stopped"; e.note = "bounced"; out.stopped++; try { const b = await blockStore.get(); if (!b.includes(e.to)) { b.push(e.to); await blockStore.set(b); } } catch (er) { /* ignore */ } lines.push("📭 The email to " + e.to + " bounced. I stopped the follow-ups; the address may be wrong."); continue; }
    if (k === "positive" || k === "neutral") { e.state = "replied"; e.note = k; out.replied++; lines.push("📩 " + who(e) + " replied" + (k === "positive" ? " and sounds interested" : " (read it to be sure)") + (snippet ? ": \"" + snippet + "\"" : "") + ". Follow-ups are stopped. Your turn: reply and offer the 10-minute call."); continue; }
    if (k === "ooo") { e.pausedUntil = new Date(now.getTime() + OOO_PAUSE_DAYS * 864e5).toISOString(); out.paused++; lines.push("🏖 " + who(e) + " is out of office. I paused their follow-ups for " + OOO_PAUSE_DAYS + " days."); continue; }
    // 2. is a follow-up due?
    let step = "";
    if (e.state === "waiting" && age >= F1_DAYS) step = "f1";
    else if (e.state === "f1" && age >= F2_DAYS && e.f1At && (now - Date.parse(e.f1At)) / 864e5 >= F2_GAP_DAYS) step = "f2";
    if (!step) { out.waiting++; continue; }
    if (out.drafted >= maxDrafts) { out.waiting++; continue; }
    const f = e[step];
    try {
      const r = await scriptCall({ action: "draft", to: e.to, subject: f.subject, text: f.body, html: brandedEmailHtml(paragraphs(f.body), { kind: emailKind(f.subject + " " + f.body), state: "" }), fromName: "Tania | WebSwan" });
      if (!(r && r.ok)) { out.failed++; continue; }
    } catch (err) { out.failed++; continue; }
    out.drafted++; delete e.pausedUntil;
    if (step === "f1") { e.state = "f1"; e.f1At = now.toISOString(); drafts.push("follow-up 1 to " + who(e) + " (" + e.to + ")"); }
    else { e.state = "done"; e.f2At = now.toISOString(); out.completed++; drafts.push("follow-up 2 to " + who(e) + " (" + e.to + ")"); done.push("✅ " + who(e) + ": all 3 emails are done (email 1 sent " + day(sent) + ", follow-up 1 saved " + day(e.f1At) + ", follow-up 2 saved today) and there has been no reply. Over to you for the next step."); }
  }
  await seqStore.set(seq);
  const msg = [];
  if (drafts.length) msg.push("📨 From Tatiana (automatic): I saved " + drafts.length + " follow-up draft" + (drafts.length === 1 ? "" : "s") + " in your Gmail Drafts, ready for you to review and send: " + drafts.join("; ") + ".");
  if (done.length) msg.push(...done);
  if (lines.length) msg.push(...lines);
  if (msg.length && typeof tellMariska === "function") { try { await tellMariska(msg.join("\n")); } catch (er) { /* the drafts are saved either way */ } }
  return out;
}
