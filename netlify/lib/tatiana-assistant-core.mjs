// Tatiana's app (Tania's own assistant): the small pure helpers its API and its background worker share.
// Everything stored for the app lives in its OWN blob store ("tatiana-assistant"), under ONE workspace name for Tania, whichever of her two
// Google accounts she signs in with, so the same chats and tasks show up on her phone and her laptop. The key builders are Aleksander's
// (alek-assistant-core.mjs): they only prefix by the name they are given, and with the store name different, the two apps share nothing.
export { LIMITS, userTurnPrefix, turnPrefix, turnKey, metaPrefix, metaKey, markerPrefix, markerKey, attachKey, attachPrefix, imgCountKey, contactsKey, healthKey,
  newTurnId, dayPart, isTurnId, isChatId, idFromKey, chatFromKey, titleFrom, countMarkers, cleanText, summarize, buildMessages, settleStale, clipAnswer,
  cleanAttachments, hasAttachments, attachNote, withAttachments, cleanContacts, cleanHealth, emptyHealth, parseDrafts } from "./alek-assistant-core.mjs";

export const STORE_NAME = "tatiana-assistant";
export const WORKSPACE = "tania";
export const tasksKey = (ws = WORKSPACE) => "tasks:" + String(ws).toLowerCase();

// Outreach, lead and office work goes to Claude (it follows the hand-off formats exactly and the web text is handed to it); plain research goes to the web engine.
const OFFICE = /\b(cold|outreach|campaign|prospect|lead|leads|boolean|x-?ray|eva|mariska|task|tasks|inbox|calendar|gmail|draft|email|e-mail|follow[- ]?up|sequence|decision maker)\b/i;
export function pickTatianaBrain(text, pick) {
  if (OFFICE.test(String(text || ""))) return "claude";
  return pick(text);
}

// ---- the action lines in her answers ----
const clip = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, n);
export const MAX_REPORTS = 2, MAX_TASKS = 6, MAX_ASKS = 4;

// Pulls ((ASK: ..)), ((FIND: ..)), ((REPORT: ..)), ((NOTIFY: ..)) and ((TASK: ..)) out of an answer, so they are never shown to Tania as text.
export function parseActions(answer) {
  const acts = { ask: [], find: [], report: [], notify: [], task: [] };
  const text = String(answer || "")
    .replace(/\(\(\s*ASK:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.ask.push(p); return ""; })
    .replace(/\(\(\s*FIND:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.find.push(p); return ""; })
    .replace(/\(\(\s*REPORT:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.report.push(p); return ""; })
    .replace(/\(\(\s*NOTIFY:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.notify.push(p); return ""; })
    .replace(/\(\(\s*TASK:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.task.push(p); return ""; })
    .replace(/\n{3,}/g, "\n\n").trim();
  return { text, ...acts };
}

// "((ASK: Eva | message))": only Eva is reachable from this app. Anything else is refused out loud, never sent.
export function parseAsk(raw) {
  const i = String(raw || "").indexOf("|");
  const who = clip(i > 0 ? raw.slice(0, i) : "", 40).toLowerCase().split(/\s+/)[0];
  const msg = clip(i > 0 ? raw.slice(i + 1) : "", 8000);
  if (who !== "eva") return { ok: false, who, why: who ? "I can only reach Eva from this app, so I did not send that to " + who + "." : "I could not tell who that message was for, so nothing was sent." };
  if (!msg) return { ok: false, who, why: "My message to Eva was empty, so nothing was sent." };
  return { ok: true, who: "eva", msg };
}

export const cleanReport = (raw) => clip(raw, 600);
export const cleanFind = (raw) => clip(raw, 3000);

// "((NOTIFY: Mariska | 2026-12-28 07:00 | note))" -> a checked pieces object, or a reason it was refused.
export function parseNotify(raw, taniaText, { fromMin = 5 * 60, toMin = 20 * 60 + 30 } = {}) {
  const parts = String(raw || "").split("|").map((x) => x.trim());
  if (!/^mariska$/i.test(parts[0] || "")) return { ok: false, why: "Timed notes only go to Mariska, so nothing was scheduled." };
  if (!/\bmariska\b/i.test(String(taniaText || ""))) return { ok: false, why: "Nothing was set for Mariska: you did not ask me to notify her." };
  const when = (parts[1] || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/);
  const note = clip(parts.slice(2).join("|"), 1500);
  if (!when || !note) return { ok: false, why: "I need a clear day, time and note to set that for Mariska, so nothing was saved." };
  const mins = Number(when[2]) * 60 + Number(when[3]);
  if (mins < fromMin || mins > toMin) return { ok: false, why: "I can only deliver a note to Mariska between 5:00 AM and 8:30 PM Pacific, so nothing was saved." };
  return { ok: true, date: when[1], time: when[2].padStart(2, "0") + ":" + when[3], note };
}

// ---- Tania's own Tasks list (this app only; separate from every other task list in the office) ----
export const TASK_LIMIT = 100;
export function cleanTasks(list) {
  const out = [], seen = new Set();
  for (const t of Array.isArray(list) ? list : []) {
    if (!t || typeof t !== "object") continue;
    const title = clip(t.title, 160); if (!title) continue;
    const id = /^[a-z0-9]{4,16}$/i.test(String(t.id || "")) ? String(t.id) : Math.random().toString(36).slice(2, 10);
    if (seen.has(id)) continue; seen.add(id);
    out.push({ id, title, due: clip(t.due, 24), done: !!t.done, at: clip(t.at, 40) || new Date().toISOString(), doneAt: t.done ? (clip(t.doneAt, 40) || "") : "" });
  }
  return out.slice(-TASK_LIMIT);
}
export function addTask(list, title, now = new Date()) {
  const t = clip(title, 160); if (!t) return cleanTasks(list);
  const cur = cleanTasks(list);
  if (cur.some((x) => !x.done && x.title.toLowerCase() === t.toLowerCase())) return cur; // never the same open task twice
  return cleanTasks([...cur, { id: Math.random().toString(36).slice(2, 10), title: t, due: "", done: false, at: now.toISOString() }]);
}
export const openTasksLine = (list) => cleanTasks(list).filter((t) => !t.done).slice(0, 30).map((t) => "- " + t.title + (t.due ? " (due " + t.due + ")" : "")).join("\n");
