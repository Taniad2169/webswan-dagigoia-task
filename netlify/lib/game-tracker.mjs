// Game + quiz tracker (Tania, Dec 9 2026: "a tracker that will tell me how many people took any of the tests, with a
// notification to Dispatch/Aleksander and a green dot on his button ... I don't need a public count on the website").
//
// COUNT ONLY. No IP address, name, email, cookie or fingerprint is ever stored or read -- the pages send just
// {event, game, level, score}. Counts live in one small blob; the only thing that leaves it is a short note dropped
// into Dispatch's own chat, which WorkPilot already polls to light his green dot. Nothing here is shown on any site.
//
// Pure functions only (no network), so every rule is testable. The Netlify function (game-ping.mjs) wires them to storage.

export const EVENTS = ["game_open", "game_play", "game_win", "quiz_start", "quiz_done"];
export const GAME_NAMES = { webswan: "WebSwan", swandesk: "SwanDesk AI", sentinel: "Sentinel DIY",
  // Dec 12 2026: the three pages in the WebSwan-Games repo now ping too. An id missing from this map is not just
  // unnamed -- cleanEvent DROPS a game_win for it entirely, so a new game is silent until it is listed here.
  "sky-dream": "Sky Dream", "sliding-puzzle": "Retro Sliding Puzzle", "language-quest": "Language Quest" };
export const DAILY_CAP = 300;          // pings counted per Pacific day; a bot cannot flood the counts or Dispatch's chat
export const MERGE_WINDOW_MS = 10 * 60e3; // plays within 10 minutes share one note (it is updated, and the dot lights again)
export const KEEP_DAYS = 60;

const int = (v, lo, hi) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

// Whitelist everything: unknown events, games or odd numbers are dropped, never stored.
export function cleanEvent(b) {
  if (!b || typeof b !== "object") return null;
  const event = String(b.event || "");
  if (!EVENTS.includes(event)) return null;
  const ev = { event };
  if (event === "game_open" || event === "game_play" || event === "game_win") {
    const g = String(b.game || "");
    if (GAME_NAMES[g]) ev.game = g; else if (event !== "game_open") return null; // Dec 18 2026: game_play (first letter click) joins game_win in needing a known game
  }
  if (event === "game_win") { const l = int(b.level, 1, 9); if (l) ev.level = l; }
  if (event === "quiz_done") {
    const total = int(b.total, 1, 50), score = int(b.score, 0, 50);
    if (total === null || score === null || score > total) return null;
    ev.score = score; ev.total = total;
  }
  return ev;
}

export const dayKey = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
export const timeLabel = (ms) => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }) + " PT";
const blankDay = () => ({ pings: 0, game_open: 0, game_play: 0, game_win: 0, quiz_start: 0, quiz_done: 0, scoreSum: 0, scoreTotal: 0, wins: {} });
export const blankState = () => ({ total: { game_open: 0, game_play: 0, game_win: 0, quiz_start: 0, quiz_done: 0 }, days: {}, last: null });

// Returns { state, counted }. Never mutates its input.
export function applyEvent(state, ev, now) {
  const s = JSON.parse(JSON.stringify(state && state.total ? state : blankState()));
  const day = dayKey(now); s.days = s.days || {};
  const d = s.days[day] = Object.assign(blankDay(), s.days[day] || {});
  if (d.pings >= DAILY_CAP) return { state: s, counted: false };
  d.pings++; d[ev.event]++; s.total[ev.event] = (s.total[ev.event] || 0) + 1;
  if (ev.event === "game_win" && ev.game) d.wins[ev.game] = (d.wins[ev.game] || 0) + 1;
  if (ev.event === "quiz_done") { d.scoreSum += ev.score; d.scoreTotal += ev.total; }
  s.last = Object.assign({ at: now }, ev);
  const keep = Object.keys(s.days).sort().slice(-KEEP_DAYS); Object.keys(s.days).forEach((k) => { if (!keep.includes(k)) delete s.days[k]; });
  return { state: s, counted: true };
}

const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

export function noticeText(state, now) {
  const d = (state.days && state.days[dayKey(now)]) || blankDay(), t = state.total, L = state.last || {};
  const wins = Object.keys(d.wins || {}).map((g) => GAME_NAMES[g] + " " + d.wins[g]).join(", ");
  const avg = d.quiz_done ? Math.round((d.scoreSum / Math.max(1, d.scoreTotal)) * 100) : null;
  const lines = ["📊 Game & quiz activity today (Pacific time)"];
  lines.push("Puzzle game: " + plural(d.game_open, "person opened it", "people opened it") + ", " + (d.game_play || 0) + " clicked letters, " + plural(d.game_win, "puzzle solved", "puzzles solved") + (wins ? " (" + wins + ")" : "") + ".");
  lines.push("Compliance quiz: " + d.quiz_start + " started, " + d.quiz_done + " finished" + (avg === null ? "" : ", average score " + avg + "%") + ".");
  let latest = "";
  if (L.event === "game_open") latest = "someone opened the puzzle game" + (L.game ? " (" + GAME_NAMES[L.game] + ")" : "");
  else if (L.event === "game_play") latest = "someone started playing the puzzle" + (L.game ? " (" + GAME_NAMES[L.game] + ")" : "");
  else if (L.event === "game_win") latest = "someone solved a " + (GAME_NAMES[L.game] || "") + " puzzle";
  else if (L.event === "quiz_start") latest = "someone started the compliance quiz";
  else if (L.event === "quiz_done") latest = "someone finished the compliance quiz with " + L.score + " of " + L.total;
  if (latest) lines.push("Latest: " + latest + " at " + timeLabel(L.at || now) + ".");
  lines.push("All time: " + t.game_open + " game opens, " + (t.game_play || 0) + " played, " + t.game_win + " solved, " + t.quiz_start + " quiz starts, " + t.quiz_done + " finished.");
  return lines.join("\n");
}

// Put the note in Dispatch's chat. Plays within MERGE_WINDOW_MS update the same note (new id so his green dot lights
// again), so a busy hour is one note, not fifty. Returns the new chat array (kept to 500, like addMessages).
export function upsertNotice(chat, text, now, newId) {
  const h = Array.isArray(chat) ? chat.slice() : [];
  const i = h.length - 1;
  const last = i >= 0 ? h[i] : null;
  if (last && last.kind === "game-tracker" && now - Date.parse(last.at || 0) < MERGE_WINDOW_MS) {
    h[i] = Object.assign({}, last, { id: newId, at: new Date(now).toISOString(), text });
  } else {
    h.push({ id: newId, at: new Date(now).toISOString(), role: "assistant", kind: "game-tracker", from: "tracker", text });
  }
  return h.slice(-500);
}

// The whole ping, with storage passed in so it can be tested without Netlify.
export async function handlePing(body, now, io, newId) {
  const ev = cleanEvent(body);
  if (!ev) return { status: 400, body: { error: "Bad event." } };
  const { state, counted } = applyEvent(await io.getState(), ev, now);
  if (!counted) return { status: 200, body: { ok: true, counted: false } };
  await io.setState(state);
  try { await io.setChat(upsertNotice(await io.getChat(), noticeText(state, now), now, newId())); } catch (e) { /* the count is saved; a missed note is not worth failing the page */ }
  return { status: 200, body: { ok: true, counted: true } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Compliance-quiz prize (Tania, Dec 10 2026): get 5 or more of the 11 questions right and you may claim the redesign deal
// -- a $1,798 website for $899 with compliance, SEO and content -- for at most 5 winners per calendar month, no more.
// This is the ONLY place the tracker keeps contact details, and only because the visitor typed them into the claim form
// and ticked the consent box. The quiz runs in the visitor's browser, so a score can be faked: every claim is a RESERVATION
// that Tania approves in Dispatch before anything is honored.
export const QUIZ_TOTAL = 11, QUIZ_WIN_MIN = 5, QUIZ_MONTHLY_CAP = 5, QUIZ_MIN_MS = 45000;
export const monthKey = (ms) => dayKey(ms).slice(0, 7);
const digits = (v) => String(v == null ? "" : v).replace(/\D/g, "");
const clip = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

// Returns a clean claim or { error } -- never throws, never trusts the page.
export function cleanClaim(b) {
  if (!b || typeof b !== "object") return { error: "Bad request." };
  if (b.website) return { error: "Bad request." }; // hidden honeypot field: only a bot fills it
  const name = clip(b.name, 80), email = clip(b.email, 120).toLowerCase(), phone = digits(b.phone);
  if (name.length < 2) return { error: "Please enter your name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: "Please enter a valid email." };
  if (phone.length < 10 || phone.length > 15) return { error: "Please enter a phone number we can reach you on." };
  if (b.consent !== true) return { error: "Please tick the box so we may contact you." };
  const score = int(b.score, 0, QUIZ_TOTAL), total = int(b.total, 1, 50), ms = int(b.ms, 0, 6 * 3600e3);
  if (score === null || total !== QUIZ_TOTAL) return { error: "Bad request." };
  if (score < QUIZ_WIN_MIN) return { error: "You need at least " + QUIZ_WIN_MIN + " right to claim." };
  if (ms === null || ms < QUIZ_MIN_MS) return { error: "Please take the quiz properly to claim." };
  return { name, email, phone, practice: clip(b.practice, 100), score, total };
}

export const blankClaims = () => ({ claims: [] });
export const spotsLeft = (state, now) => Math.max(0, QUIZ_MONTHLY_CAP - ((state && state.claims) || []).filter((c) => c.month === monthKey(now)).length);

// Pure: returns { status, state, claim?, n?, error? }. status: "ok" | "full" | "duplicate"
export function applyClaim(state, claim, now, newId) {
  const st = JSON.parse(JSON.stringify(state && Array.isArray(state.claims) ? state : blankClaims()));
  const mk = monthKey(now);
  if (st.claims.some((c) => c.email === claim.email || c.phone === digits(claim.phone))) return { status: "duplicate", state: st };
  const used = st.claims.filter((c) => c.month === mk).length;
  if (used >= QUIZ_MONTHLY_CAP) return { status: "full", state: st };
  const rec = Object.assign({ id: newId(), at: new Date(now).toISOString(), month: mk, status: "pending" }, claim, { phone: digits(claim.phone) });
  st.claims.push(rec);
  return { status: "ok", state: st, claim: rec, n: used + 1 };
}

export function claimNoticeText(c, n, now) {
  return ["\ud83c\udfc6 QUIZ WINNER CLAIM " + n + " of " + QUIZ_MONTHLY_CAP + " this month (" + timeLabel(now) + ")",
    c.name + " scored " + c.score + " of " + c.total + " on the compliance quiz and asked for the $899 website offer ($1,798 value, with compliance, SEO and content).",
    "Email: " + c.email + " | Phone: " + c.phone + (c.practice ? " | Practice: " + c.practice : ""),
    "This is a RESERVATION: the score comes from the visitor's browser, so confirm it before you honor it. Reference " + c.id + "."].join("\n");
}

export function addClaimNotice(chat, text, now, newId) {
  const h = Array.isArray(chat) ? chat.slice() : [];
  h.push({ id: newId, at: new Date(now).toISOString(), role: "assistant", kind: "game-claim", from: "tracker", text });
  return h.slice(-500);
}

// The whole claim / spots request, storage passed in so it is testable. action: "quiz_spots" | "quiz_claim"
export async function handleQuizAction(b, now, io, newId) {
  if (b && b.action === "quiz_spots") return { status: 200, body: { ok: true, left: spotsLeft(await io.getClaims(), now), cap: QUIZ_MONTHLY_CAP } };
  const claim = cleanClaim(b);
  if (claim.error) return { status: 400, body: { error: claim.error } };
  const r = applyClaim(await io.getClaims(), claim, now, newId);
  if (r.status === "duplicate") return { status: 200, body: { ok: true, duplicate: true } };
  if (r.status === "full") return { status: 200, body: { ok: true, full: true, left: 0 } };
  await io.setClaims(r.state);
  try { await io.setChat(addClaimNotice(await io.getChat(), claimNoticeText(r.claim, r.n, now), now, newId())); } catch (e) { /* the claim is saved; a missed note is not worth failing the winner */ }
  return { status: 200, body: { ok: true, saved: true, left: spotsLeft(r.state, now) } };
}
