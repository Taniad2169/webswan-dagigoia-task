// Game + quiz tracker (Tania, Dec 9 2026: "a tracker that will tell me how many people took any of the tests, with a
// notification to Dispatch/Aleksander and a green dot on his button ... I don't need a public count on the website").
//
// COUNT ONLY. No IP address, name, email, cookie or fingerprint is ever stored or read -- the pages send just
// {event, game, level, score}. Counts live in one small blob; the only thing that leaves it is a short note dropped
// into Dispatch's own chat, which WorkPilot already polls to light his green dot. Nothing here is shown on any site.
//
// Pure functions only (no network), so every rule is testable. The Netlify function (game-ping.mjs) wires them to storage.

export const EVENTS = ["game_open", "game_win", "quiz_start", "quiz_done"];
export const GAME_NAMES = { webswan: "WebSwan", swandesk: "SwanDesk AI", sentinel: "Sentinel DIY" };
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
  if (event === "game_open" || event === "game_win") {
    const g = String(b.game || "");
    if (GAME_NAMES[g]) ev.game = g; else if (event === "game_win") return null;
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
const blankDay = () => ({ pings: 0, game_open: 0, game_win: 0, quiz_start: 0, quiz_done: 0, scoreSum: 0, scoreTotal: 0, wins: {} });
export const blankState = () => ({ total: { game_open: 0, game_win: 0, quiz_start: 0, quiz_done: 0 }, days: {}, last: null });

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
  lines.push("Puzzle game: " + plural(d.game_open, "person opened it", "people opened it") + ", " + plural(d.game_win, "puzzle solved", "puzzles solved") + (wins ? " (" + wins + ")" : "") + ".");
  lines.push("Compliance quiz: " + d.quiz_start + " started, " + d.quiz_done + " finished" + (avg === null ? "" : ", average score " + avg + "%") + ".");
  let latest = "";
  if (L.event === "game_open") latest = "someone opened the puzzle game" + (L.game ? " (" + GAME_NAMES[L.game] + ")" : "");
  else if (L.event === "game_win") latest = "someone solved a " + (GAME_NAMES[L.game] || "") + " puzzle";
  else if (L.event === "quiz_start") latest = "someone started the compliance quiz";
  else if (L.event === "quiz_done") latest = "someone finished the compliance quiz with " + L.score + " of " + L.total;
  if (latest) lines.push("Latest: " + latest + " at " + timeLabel(L.at || now) + ".");
  lines.push("All time: " + t.game_open + " game opens, " + t.game_win + " solved, " + t.quiz_start + " quiz starts, " + t.quiz_done + " finished.");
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
