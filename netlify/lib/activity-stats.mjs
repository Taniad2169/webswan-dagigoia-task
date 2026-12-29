// One shared, count-only activity ledger (Tania, Dec 18 2026): "accurate numbers of anyone that clicked on the letters of the
// puzzle even if they didn't get it right, anyone that played the compliance quiz, anyone on digital solutions that ran a
// compliance audit from the app, anyone that interacted with Sentinel, Rosie and Rachel ... which day and time".
// Until now only the games kept totals; Sentinel/Rosie/Rachel/audits left one note per visit in Dispatch's 500-message chat,
// which scrolls away, so there was no number to read back. This keeps a small per-day, per-hour (Pacific) count for each source.
//
// COUNT ONLY: no IP, name, email or cookie. A visit id (sid) is used only to avoid counting the same visit twice and is kept
// for 3 days at most. Pure functions: the Netlify side only does storage (logActivity at the bottom).
export const SOURCES = {
  puzzle_open: "Puzzle opened", puzzle_play: "Puzzle: clicked letters", puzzle_win: "Puzzle solved",
  quiz_start: "Compliance quiz started", quiz_done: "Compliance quiz finished",
  audit_run: "Compliance test run (Digital Solutions)", audit_request: "Free audit requested",
  diy_quiz_play: "DIY Website Challenge started", diy_quiz_done: "DIY Website Challenge finished",
  sentinel: "Sentinel (DIY website chat)", rosie: "Rosie chat", grace: "Grace chat (nonprofit and funding page)", rachel: "Rachel chat/booking",
  mache_application: "Mache Aytien Global application submitted",
  wsmn_visit: "WSMN directory visit (ads.webswanmedianetwork.com)"
};
// How Tania asked to see them grouped when she asks for the numbers.
export const GROUPS = [
  ["Games", ["puzzle_open", "puzzle_play", "puzzle_win", "quiz_start", "quiz_done", "diy_quiz_play", "diy_quiz_done"]],
  ["Digital Solutions", ["audit_run", "audit_request"]],
  ["Sentinel", ["sentinel"]], ["Rosie", ["rosie"]], ["Grace", ["grace"]], ["Rachel", ["rachel"]], ["Mache Aytien Global", ["mache_application"]],
  ["WSMN directory", ["wsmn_visit"]]
];
export const KEEP_DAYS = 90, SEEN_KEEP_MS = 3 * 86400e3, SEEN_MAX = 4000;

export const dayKey = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
export const hourPT = (ms) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hour12: false }).format(new Date(ms))) % 24;
const stamp = (ms) => new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT";
const clean = (s) => String(s || "").replace(/[^\w-]/g, "").slice(0, 40);

export const blankLedger = () => ({ days: {}, seen: {} });

// Returns { state, counted }. `sid` (optional) makes the count once per visit per source. `game` (optional) splits puzzle sources by game.
export function recordActivity(state, src, now, sid, game) {
  if (!SOURCES[src]) return { state, counted: false };
  const s = JSON.parse(JSON.stringify(state && state.days ? state : blankLedger()));
  s.seen = s.seen || {};
  for (const k of Object.keys(s.seen)) if (now - s.seen[k] > SEEN_KEEP_MS) delete s.seen[k];
  const id = sid ? src + ":" + clean(sid) : "";
  if (id) {
    if (s.seen[id]) return { state: s, counted: false };
    s.seen[id] = now;
    const ks = Object.keys(s.seen); if (ks.length > SEEN_MAX) ks.sort((a, b) => s.seen[a] - s.seen[b]).slice(0, ks.length - SEEN_MAX).forEach((k) => delete s.seen[k]);
  }
  const d = (s.days[dayKey(now)] = s.days[dayKey(now)] || {});
  const e = (d[src] = d[src] || { n: 0, hours: {}, last: 0 });
  e.n++; e.hours[hourPT(now)] = (e.hours[hourPT(now)] || 0) + 1; e.last = now;
  if (game) { e.games = e.games || {}; const g = clean(game); if (g) e.games[g] = (e.games[g] || 0) + 1; }
  const keep = Object.keys(s.days).sort().slice(-KEEP_DAYS); Object.keys(s.days).forEach((k) => { if (!keep.includes(k)) delete s.days[k]; });
  return { state: s, counted: true };
}

// { today, last7, total, lastAt, busiestHour, games } for one source. Totals cover the days kept (90).
export function sourceStats(state, src, now) {
  const days = (state && state.days) || {}, today = dayKey(now), out = { today: 0, last7: 0, total: 0, lastAt: 0, hours: {}, games: {} };
  const cutoff = dayKey(now - 6 * 86400e3);
  for (const k of Object.keys(days)) {
    const e = days[k] && days[k][src]; if (!e) continue;
    out.total += e.n; if (k >= cutoff) out.last7 += e.n; if (k === today) out.today += e.n;
    out.lastAt = Math.max(out.lastAt, e.last || 0);
    for (const h of Object.keys(e.hours || {})) out.hours[h] = (out.hours[h] || 0) + e.hours[h];
    for (const g of Object.keys(e.games || {})) out.games[g] = (out.games[g] || 0) + e.games[g];
  }
  const hs = Object.keys(out.hours).sort((a, b) => out.hours[b] - out.hours[a]);
  out.busiestHour = hs.length ? Number(hs[0]) : null;
  return out;
}
const hr12 = (h) => (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? " AM" : " PM");

export function numbersText(state, now) {
  const lines = ["VISITOR NUMBERS (counts of separate visits, Pacific time; no names or contact details are kept):"];
  for (const [title, srcs] of GROUPS) {
    lines.push(title.toUpperCase() + ":");
    for (const src of srcs) {
      const st = sourceStats(state, src, now);
      let line = "- " + SOURCES[src] + ": today " + st.today + ", last 7 days " + st.last7 + ", last 90 days " + st.total;
      if (st.lastAt) line += ", most recent " + stamp(st.lastAt) + (st.busiestHour === null ? "" : ", busiest hour " + hr12(st.busiestHour) + " PT");
      const g = Object.keys(st.games).map((k) => k + " " + st.games[k]).join(", ");
      if (g) line += " (by game: " + g + ")";
      lines.push(line);
    }
  }
  const o = sourceStats(state, "puzzle_open", now), p = sourceStats(state, "puzzle_play", now);
  lines.push("Note: \"Puzzle opened\" counts page loads (a reload counts again); \"clicked letters\" counts a visit once, the first time they touch a letter, right or wrong. Puzzle plays that began before " + "this counter went live are not in these numbers.");
  if (o.total || p.total) lines.push("Last 90 days: " + o.total + " opens, " + p.total + " who actually clicked letters.");
  return lines.join("\n");
}

// Storage wrapper used by the Netlify functions. Never throws and never blocks a visitor.
export async function logActivity(src, sid, game) {
  try {
    const { getStore } = await import("@netlify/blobs");
    const st = getStore({ name: "activity-stats", consistency: "strong" });
    const r = recordActivity(await st.get("ledger", { type: "json" }), src, Date.now(), sid, game);
    if (r.counted) await st.setJSON("ledger", r.state);
    return r.counted;
  } catch (e) { return false; }
}
export async function readNumbers() {
  const { getStore } = await import("@netlify/blobs");
  const st = getStore({ name: "activity-stats", consistency: "strong" });
  return numbersText(await st.get("ledger", { type: "json" }), Date.now());
}
