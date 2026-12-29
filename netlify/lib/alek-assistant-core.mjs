// Aleksander's Assistant: the small, testable pieces behind the API and the background worker.
// Everything here is plain logic (no network), so the tests can run it.
//
// Storage model (Netlify Blobs store "alek-assistant"). One blob per exchange ("turn"), grouped into chats, so the API (which
// creates turns and marks them seen) and the background worker (which fills in the answer) never overwrite each other's data.
// Counts for the green dot use tiny marker blobs, so checking for news is a key listing (no blob reads).
//   t:<email>:<chat>:<turn>  ->  { id, chat, ask, at, status: pending|done|error, answer, provider, doneAt, seen }
//   c:<email>:<chat>         ->  { id, title, at, last }          (written only by the API)
//   a:<email>:<chat>:<turn>  ->  { images:[{type,data}], doc:{name,text} }  attachments for ONE turn (worker reads, then deletes)
//   n:<email>:<day>          ->  number of photos sent that day (a small cost guard)
//   p:<email>:<chat>:<turn>  ->  "1"   a turn is being worked on   (API creates, worker deletes)
//   u:<email>:<chat>:<turn>  ->  "1"   an answer he has not seen   (worker creates, API deletes)
//   k:<email>                ->  [ { name, phone } ]   his phone book (names only go to the AI; numbers stay on the server and his phone)
//   h:<email>                ->  { fast, history, log, targets }   fasting timer, daily food log, daily targets
//   push:<email>             ->  [ PushSubscription, ... ]
//   vapid                    ->  { publicKey, privateKey }

export const ALEK_EMAIL = "alekreid45@gmail.com";
export const LIMITS = { text: 6000, context: 10, listLimit: 40, perDay: 60, answerChars: 24000, pendingMinutes: 20, chats: 60, titleChars: 60,
  images: 3, imageChars: 900000, docChars: 14000, imagesPerDay: 20, contacts: 60, healthChars: 60000 };

const em = (email) => String(email).toLowerCase();
export const userTurnPrefix = (email) => "t:" + em(email) + ":";
export const turnPrefix = (email, chat) => "t:" + em(email) + ":" + chat + ":";
export const turnKey = (email, chat, id) => turnPrefix(email, chat) + id;
export const metaPrefix = (email) => "c:" + em(email) + ":";
export const metaKey = (email, chat) => metaPrefix(email) + chat;
export const markerPrefix = (kind, email, chat) => kind + ":" + em(email) + ":" + (chat ? chat + ":" : "");
export const attachKey = (email, chat, id) => "a:" + em(email) + ":" + chat + ":" + id;
export const attachPrefix = (email, chat) => "a:" + em(email) + ":" + chat + ":";
export const contactsKey = (email) => "k:" + em(email);
export const healthKey = (email) => "h:" + em(email);
export const imgCountKey = (email, day) => "n:" + em(email) + ":" + day;
export const markerKey = (kind, email, chat, id) => markerPrefix(kind, email, chat) + id;

// Sortable id: day, time, random. The day part lets us count "today's" turns from the keys alone.
export function newTurnId(now = new Date(), rand = Math.random().toString(36).slice(2, 8)) {
  const p = (n, l = 2) => String(n).padStart(l, "0");
  return now.getUTCFullYear() + p(now.getUTCMonth() + 1) + p(now.getUTCDate()) + "-" + p(now.getUTCHours()) + p(now.getUTCMinutes()) + p(now.getUTCSeconds()) + "-" + rand;
}
export const dayPart = (now = new Date()) => newTurnId(now, "x").slice(0, 8);
export const isTurnId = (id) => /^\d{8}-\d{6}-[a-z0-9]{3,12}$/.test(String(id || ""));
export const isChatId = isTurnId; // chats use the same sortable id format
export const idFromKey = (key) => String(key).split(":").pop();
export const chatFromKey = (key) => String(key).split(":").slice(-2, -1)[0] || "";
export function idTime(id) { const m = String(id).match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN; }
export const titleFrom = (text) => { const t = cleanText(text).replace(/\s+/g, " "); return t.length > LIMITS.titleChars ? t.slice(0, LIMITS.titleChars - 1).trimEnd() + "\u2026" : t; };

// From marker KEYS only: how many answers are unseen, how many turns are still running (stale ones ignored), and per chat.
export function countMarkers(unseenKeys, pendingKeys, now = Date.now()) {
  const byChat = {};
  for (const k of unseenKeys || []) { const c = chatFromKey(k); byChat[c] = (byChat[c] || 0) + 1; }
  const live = (pendingKeys || []).filter((k) => { const t = idTime(idFromKey(k)); return Number.isFinite(t) && now - t < LIMITS.pendingMinutes * 60e3; });
  const pendingByChat = {}; for (const k of live) { const c = chatFromKey(k); pendingByChat[c] = (pendingByChat[c] || 0) + 1; }
  return { unseen: (unseenKeys || []).length, pending: live.length, byChat, pendingByChat };
}

export function cleanText(t) {
  return String(t == null ? "" : t).replace(/\u0000/g, "").replace(/\r\n/g, "\n").trim().slice(0, LIMITS.text);
}

// Research questions go to Perplexity (live web, with sources). Writing and teaching go to Claude, which writes better and
// does not need the web to do it. If the chosen brain is down, askAI falls back to another one by itself.
const WRITING = /\b(write|draft|reply|respond|rewrite|rephrase|proofread|polish|letter|e-?mail|text message|text him|text her|text them|resume|r[eé]sum[eé]|cover (letter|note)|thank[- ]you|follow[- ]?up|apolog)/i;
const RESEARCH = /\b(find|search|look (it |this |that |them )?up|research|compare|best|cheapest|near me|nearby|jobs?|hiring|openings?|apply|loans?|grants?|funding|price|prices|cost|how much|reviews?|latest|today|this week|news|available|deadline|requirements?|who (is|are|does)|where (can|do|to)|app for|website for)\b/i;
// Tania, Dec 24 2026 (Tatiana "is not a native speaker... I don't understand what she's saying"): a practice turn that happened to say
// "today" or "best" went to the web-search brain, which answered in broken, mixed languages. Language practice and translation always go
// to Claude: tutor words, a message written in another language, or a chat whose last answer was a practice line.
const TUTOR = /\b(practi[cs]e|tutor|lesson|score me|how did i do|end practice|translat\w*|spanish|portuguese|french|creole|krey[oò]l|italian|espa[nñ]ol|portugu[eê]s|fran[cç]ais|italiano)\b/i;
const FOREIGN = /[áàâãäéèêëíìîïóòôõöúùûüçñ¿¡œ]|\b(hola|gracias|oi|obrigad[oa]|ol[aá]|bonjour|merci|ciao|grazie|bonjou|m[eè]si|como|qu[eé]|voc[eê]|n[aã]o|bueno|tudo|s[ií]|oui|sto|stai)\b/i;
export function isLanguagePractice(text, lastAnswer) {
  const t = String(text || ""), a = String(lastAnswer || "");
  return TUTOR.test(t) || FOREIGN.test(t) || /^English:/m.test(a) || (a.length < 600 && FOREIGN.test(a));
}
// Stock questions need the brain that can search live, or prices get made up (Tania, Dec 29 2026).
const STOCK = /\b(stock market|stocks|(?:a|the|this|that) stock(?! (?:photo|image|footage))|stock (?:price|of)|share price|shares of|ticker|stock alerts?|cash ?app stocks?|stocks? watch ?list|day[- ]?trad\w+|swing[- ]trad\w+|trading (?:stocks?|options?|crypto)|good (?:stock|investment)|invest(?:ing)? in)\b/i;
export const isStockAsk = (text) => { const t = String(text || ""); return STOCK.test(t) || /\$[A-Z]{1,5}\b|\b[A-Z]{2,5} stock\b/.test(t); };
export const NO_LIVE_STOCK = "I could not reach live market search just now, so I am not giving any price or opinion from memory. Please ask me again in a minute.";

export function pickBrain(text, lastAnswer) {
  const t = String(text || "");
  if (isLanguagePractice(t, lastAnswer)) return "claude";
  if (isStockAsk(t)) return "perplexity";
  if (WRITING.test(t)) return "claude";
  if (RESEARCH.test(t)) return "perplexity";
  return "claude";
}

// The model's own context: the last few finished exchanges, oldest first, as chat messages.
export function buildMessages(turns, thisTurn, att) {
  const done = (turns || []).filter((t) => t && t.status === "done" && t.id !== thisTurn.id && t.ask && t.answer)
    .sort((a, b) => (a.id < b.id ? -1 : 1)).slice(-LIMITS.context);
  const msgs = [];
  for (const t of done) {
    msgs.push({ role: "user", content: String(t.ask).slice(0, 2500) });
    msgs.push({ role: "assistant", content: String(t.answer).slice(0, 3500) });
  }
  msgs.push({ role: "user", content: att ? withAttachments(thisTurn.ask, att) : cleanText(thisTurn.ask) });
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
    turns: list.map((t) => ({ id: t.id, ask: t.ask, at: t.at, status: t.status, answer: t.answer || "", provider: t.provider || "", seen: !!t.seen, att: t.att || null })),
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


// ---- Attachments (a photo from the camera, a document he picked) ----
// Photos are shrunk on his phone before they are sent, so a photo costs a small, fixed amount. Only JPEG, PNG and WebP.
// Documents are turned into text on his phone (no AI credits spent reading them); only the text is sent.
const IMG_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export function cleanAttachments(b) {
  const out = { images: [], doc: null };
  const imgs = Array.isArray(b && b.images) ? b.images : [];
  if (imgs.length > LIMITS.images) return { error: "You can send up to " + LIMITS.images + " photos at a time." };
  for (const im of imgs) {
    const type = String(im && im.type || "").toLowerCase(); const data = String(im && im.data || "");
    if (!IMG_TYPES.has(type) || !/^[A-Za-z0-9+/=]+$/.test(data) || data.length < 100) return { error: "That photo could not be read. Please try another." };
    if (data.length > LIMITS.imageChars) return { error: "That photo is too big. Please take it again or pick a smaller one." };
    out.images.push({ type, data });
  }
  if (b && b.doc && typeof b.doc === "object") {
    const text = String(b.doc.text == null ? "" : b.doc.text).replace(/\u0000/g, "").replace(/\r\n/g, "\n").trim().slice(0, LIMITS.docChars);
    const name = String(b.doc.name || "document").replace(/[^\w .()\-]/g, "").trim().slice(0, 80) || "document";
    if (text) out.doc = { name, text };
  }
  return out;
}
export const hasAttachments = (a) => !!(a && ((a.images && a.images.length) || a.doc));
export const attachNote = (a) => (hasAttachments(a) ? { images: a.images.length, doc: a.doc ? a.doc.name : "" } : null);

// The last message of the conversation: his words, plus the document text and the photos for THIS turn only.
// Earlier turns are sent as plain text, so a photo is paid for once and never again.
export function withAttachments(text, a) {
  let t = cleanText(text);
  if (a && a.doc) t += "\n\n[Attached document: " + a.doc.name + "]\n" + a.doc.text + "\n[End of document]";
  if (!a || !a.images || !a.images.length) return t;
  return [...a.images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.type, data: im.data } })), { type: "text", text: t || "Please look at this." }];
}


// ---- Phone book (so a text draft can open Messages already addressed) ----
export function cleanPhone(p) {
  let d = String(p == null ? "" : p).replace(/[^\d+]/g, ""); const plus = d.startsWith("+"); d = d.replace(/\+/g, "");
  if (!plus && d.length === 10) d = "1" + d;
  if (d.length < 8 || d.length > 15) return "";
  return "+" + d;
}
export function cleanContacts(list) {
  const out = []; const seen = new Set();
  for (const c of Array.isArray(list) ? list : []) {
    const name = String(c && c.name || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40); const phone = cleanPhone(c && c.phone);
    if (!name || !phone || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase()); out.push({ name, phone }); if (out.length >= LIMITS.contacts) break;
  }
  return out;
}

// ---- Fasting timer + daily food log (kept on the server, so clearing his phone does not lose it) ----
const clampNum = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };
const round1 = (n) => Math.round(n * 10) / 10;
export function emptyHealth() { return { fast: null, history: [], log: {}, targets: { kcal: null, protein: null } }; }
export function cleanHealth(h, now = Date.now()) {
  const out = emptyHealth(); if (!h || typeof h !== "object") return out;
  const T0 = Date.UTC(2020, 0, 1); const label = (x) => String(x == null ? "" : x).replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 24);
  const f = h.fast;
  if (f && Number.isFinite(+f.start) && +f.start > T0 && +f.start <= now + 864e5) { const g = clampNum(f.goal, 1, 96); if (g) out.fast = { start: Math.round(+f.start), goal: g, label: label(f.label) }; }
  for (const e of Array.isArray(h.history) ? h.history.slice(-60) : []) {
    if (e && Number.isFinite(+e.start) && Number.isFinite(+e.end) && +e.start > T0 && +e.end >= +e.start) { const g = clampNum(e.goal, 1, 96); if (g) out.history.push({ start: Math.round(+e.start), end: Math.round(+e.end), goal: g, label: label(e.label) }); }
  }
  const days = Object.keys(h.log && typeof h.log === "object" ? h.log : {}).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().slice(-45);
  for (const d of days) {
    const list = [];
    for (const m of Array.isArray(h.log[d]) ? h.log[d].slice(0, 40) : []) {
      const name = String(m && m.t || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 80); const kcal = clampNum(m && m.kcal, 0, 5000);
      if (!name || kcal == null) continue;
      list.push({ id: String(m.id || "").replace(/[^a-z0-9]/gi, "").slice(0, 24) || Math.random().toString(36).slice(2, 10), t: name, kcal: Math.round(kcal), p: round1(clampNum(m.p, 0, 500) || 0), c: round1(clampNum(m.c, 0, 800) || 0), f: round1(clampNum(m.f, 0, 500) || 0), fi: round1(clampNum(m.fi, 0, 200) || 0) });
    }
    if (list.length) out.log[d] = list;
  }
  const t = h.targets || {}; out.targets = { kcal: clampNum(t.kcal, 500, 10000), protein: clampNum(t.protein, 10, 600) };
  return out;
}
