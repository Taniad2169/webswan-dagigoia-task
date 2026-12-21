// Aleksander's Assistant: the small, testable pieces behind the API and the background worker.
// Everything here is plain logic (no network), so the tests can run it.
//
// Storage model (Netlify Blobs store "alek-assistant"): one blob per exchange ("turn"), so the API (which creates
// and marks seen) and the background worker (which fills in the answer) never overwrite each other's data.
//   t:<email>:<YYYYMMDD>-<HHMMSS>-<rand>  ->  { id, ask, at, status: pending|done|error, answer, provider, doneAt, seen }
//   push:<email>                          ->  [ PushSubscription, ... ]
//   vapid                                 ->  { publicKey, privateKey }

export const ALEK_EMAIL = "alekreid45@gmail.com";
export const LIMITS = { text: 6000, context: 10, listLimit: 40, perDay: 60, answerChars: 24000, pendingMinutes: 20 };

export const turnPrefix = (email) => "t:" + String(email).toLowerCase() + ":";

// Sortable id: day, time, random. The day part lets us count "today's" turns with a prefix listing.
export function newTurnId(now = new Date(), rand = Math.random().toString(36).slice(2, 8)) {
  const p = (n, l = 2) => String(n).padStart(l, "0");
  return now.getUTCFullYear() + p(now.getUTCMonth() + 1) + p(now.getUTCDate()) + "-" + p(now.getUTCHours()) + p(now.getUTCMinutes()) + p(now.getUTCSeconds()) + "-" + rand;
}
export const dayPart = (now = new Date()) => newTurnId(now, "x").slice(0, 8);
export const turnKey = (email, id) => turnPrefix(email) + id;
export const isTurnId = (id) => /^\d{8}-\d{6}-[a-z0-9]{3,12}$/.test(String(id || ""));

export function cleanText(t) {
  return String(t == null ? "" : t).replace(/\u0000/g, "").replace(/\r\n/g, "\n").trim().slice(0, LIMITS.text);
}

// Research questions go to Perplexity (live web, with sources). Writing and teaching go to Claude, which writes better and
// does not need the web to do it. If the chosen brain is down, askAI falls back to another one by itself.
const WRITING = /\b(write|draft|reply|respond|rewrite|rephrase|proofread|polish|letter|e-?mail|text message|text him|text her|text them|resume|r[eé]sum[eé]|cover (letter|note)|thank[- ]you|follow[- ]?up|apolog)/i;
const RESEARCH = /\b(find|search|look (it |this |that |them )?up|research|compare|best|cheapest|near me|nearby|jobs?|hiring|openings?|apply|loans?|grants?|funding|price|prices|cost|how much|reviews?|latest|today|this week|news|available|deadline|requirements?|who (is|are|does)|where (can|do|to)|app for|website for)\b/i;
export function pickBrain(text) {
  const t = String(text || "");
  if (WRITING.test(t)) return "claude";
  if (RESEARCH.test(t)) return "perplexity";
  return "claude";
}

// The model's own context: the last few finished exchanges, oldest first, as chat messages.
export function buildMessages(turns, thisTurn) {
  const done = (turns || []).filter((t) => t && t.status === "done" && t.id !== thisTurn.id && t.ask && t.answer)
    .sort((a, b) => (a.id < b.id ? -1 : 1)).slice(-LIMITS.context);
  const msgs = [];
  for (const t of done) {
    msgs.push({ role: "user", content: String(t.ask).slice(0, 2500) });
    msgs.push({ role: "assistant", content: String(t.answer).slice(0, 3500) });
  }
  msgs.push({ role: "user", content: cleanText(thisTurn.ask) });
  return msgs;
}

// A turn still "pending" after this long is shown as an error (the worker died) instead of spinning forever.
export function settleStale(turn, now = Date.now()) {
  if (turn && turn.status === "pending" && turn.at && now - Date.parse(turn.at) > LIMITS.pendingMinutes * 60e3) {
    return { ...turn, status: "error", answer: "That one took too long and stopped. Please ask again.", doneAt: new Date(now).toISOString(), seen: false };
  }
  return turn;
}

// What the phone shows: newest last, the count for the green dot, and how many are still running.
export function summarize(turns, now = Date.now()) {
  const list = (turns || []).filter(Boolean).map((t) => settleStale(t, now)).sort((a, b) => (a.id < b.id ? -1 : 1)).slice(-LIMITS.listLimit);
  return {
    turns: list.map((t) => ({ id: t.id, ask: t.ask, at: t.at, status: t.status, answer: t.answer || "", provider: t.provider || "", seen: !!t.seen })),
    unseen: list.filter((t) => (t.status === "done" || t.status === "error") && !t.seen).length,
    pending: list.filter((t) => t.status === "pending").length,
  };
}

// Draft cards: ===DRAFT email=== ... ===END=== (the app uses the same rule).
export function parseDrafts(answer) {
  const out = []; const re = /===DRAFT (email|text|letter)===\n?([\s\S]*?)\n?===END===/gi; let m;
  while ((m = re.exec(String(answer || "")))) out.push({ type: m[1].toLowerCase(), body: m[2].trim() });
  return out;
}

export const clipAnswer = (t) => String(t || "").slice(0, LIMITS.answerChars);
