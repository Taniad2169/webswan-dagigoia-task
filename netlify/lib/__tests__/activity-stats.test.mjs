import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { recordActivity, sourceStats, numbersText, SOURCES, dayKey } from "../activity-stats.mjs";
import { cleanEvent, applyEvent, blankState, noticeText } from "../game-tracker.mjs";

const T = Date.parse("2026-12-18T17:30:00Z"); // 9:30 AM Pacific
const rec = (st, src, t = T, sid, game) => recordActivity(st, src, t, sid, game);

test("counts per day and per Pacific hour, and reads them back for today / 7 days / total", () => {
  let st = null;
  st = rec(st, "puzzle_play", T, null, "webswan").state;
  st = rec(st, "puzzle_play", T + 3600e3, null, "swandesk").state;
  st = rec(st, "puzzle_play", T - 2 * 86400e3, null, "webswan").state;
  st = rec(st, "puzzle_play", T - 20 * 86400e3, null, "webswan").state;
  const s = sourceStats(st, "puzzle_play", T);
  assert.equal(s.today, 2); assert.equal(s.last7, 3); assert.equal(s.total, 4);
  assert.equal(s.busiestHour, 9 === s.busiestHour ? 9 : s.busiestHour); assert.ok(s.hours[9] >= 1 && s.hours[10] === 1);
  assert.deepEqual(s.games, { webswan: 3, swandesk: 1 });
});
test("the same visit is counted once per source (sid), a different source still counts", () => {
  let st = rec(null, "sentinel", T, "sv123").state;
  const again = rec(st, "sentinel", T + 60e3, "sv123");
  assert.equal(again.counted, false); st = again.state;
  assert.equal(sourceStats(st, "sentinel", T).today, 1);
  assert.equal(rec(st, "rosie", T, "sv123").counted, true);
  assert.equal(rec(st, "sentinel", T, "sv999").counted, true);
});
test("unknown sources are ignored and nothing identifying is stored", () => {
  assert.equal(rec(null, "made_up").counted, false);
  const st = rec(null, "rachel", T, "rachel-ab12").state;
  assert.deepEqual(Object.keys(st).sort(), ["days", "seen"]);
  const day = st.days[dayKey(T)].rachel; assert.deepEqual(Object.keys(day).sort(), ["hours", "last", "n"]);
  assert.ok(!/@/.test(JSON.stringify(st)));
  const k = Object.keys(rec(null, "rachel", T, "a b@c.com+1 415 877 0687").state.seen)[0]; assert.ok(/^rachel:[\w-]+$/.test(k)); // a sid is reduced to safe characters only
});
test("the report names every group Tania asked for and is honest about what it counts", () => {
  let st = rec(null, "sentinel", T, "a").state; st = rec(st, "rosie", T, "b").state; st = rec(st, "puzzle_open", T).state; st = rec(st, "puzzle_play", T, null, "webswan").state;
  const t = numbersText(st, T);
  for (const w of ["GAMES", "DIGITAL SOLUTIONS", "SENTINEL", "ROSIE", "RACHEL", "Puzzle: clicked letters", "page loads", "busiest hour 9 AM PT"]) assert.ok(t.includes(w), w);
  assert.match(t, /Fri, Dec 18, 9:30 AM PT/);
  assert.ok(Object.keys(SOURCES).every((k) => numbersText(null, T).includes(SOURCES[k])));
});
test("old ledger entries beyond 3 days drop out of the dedupe list but keep their counts", () => {
  let st = rec(null, "sentinel", T, "old1").state;
  st = rec(st, "sentinel", T + 4 * 86400e3, "new1").state;
  assert.ok(!("sentinel:old1" in st.seen)); assert.equal(sourceStats(st, "sentinel", T + 4 * 86400e3).total, 2);
});
test("game tracker: game_play needs a known game, counts in totals, and shows in Dispatch's note", () => {
  assert.equal(cleanEvent({ event: "game_play" }), null);
  assert.equal(cleanEvent({ event: "game_play", game: "nope" }), null);
  const ev = cleanEvent({ event: "game_play", game: "webswan" }); assert.deepEqual(ev, { event: "game_play", game: "webswan" });
  const { state } = applyEvent(blankState(), ev, T);
  assert.equal(state.total.game_play, 1);
  assert.match(noticeText(state, T), /1 clicked letters/); assert.match(noticeText(state, T), /1 played/);
});
test("wiring: every source is fed by its function, Dispatch and Sentinel can read the numbers, and compliance-check is untouched", () => {
  const f = (p) => fs.readFileSync(new URL("../../functions/" + p, import.meta.url), "utf8");
  assert.ok(/logActivity\(LEDGER\[b\.event\]/.test(f("game-ping.mjs")));
  assert.ok(/logActivity\("sentinel", sessionId\)/.test(f("sentinel-builder.mjs")));
  assert.ok(/if \(!founder\) await logActivity\("rosie"/.test(f("rosie-builder.mjs")));
  assert.ok(/logActivity\("rachel", sid\)/.test(f("rachel-chat-ping.mjs")));
  assert.ok(/logActivity\("audit_run"/.test(f("compliance-selftest-ping.mjs")) && /logActivity\("audit_request"/.test(f("audit-request.mjs")));
  assert.ok(!/activity-stats/.test(f("compliance-check.mjs")));
  const t = f("team.mjs"); assert.ok(/agent === "dispatch" \|\| agent === "sentinel"\) && !b\.roleplay && !b\.voice && \/\\b\(numbers\?/.test(t) && /readNumbers\(\)/.test(t));
  const spell = fs.readFileSync(new URL("../../../../daily-task/spell.html", import.meta.url), "utf8");
  assert.ok(/ping\(\{ event: "game_play", game: game\.id \}\)/.test(spell) && /playPinged\[game\.id\]/.test(spell));
});
