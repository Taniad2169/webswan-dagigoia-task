// Dec 9 2026: game + quiz tracker. Count-only, notifies Dispatch's chat (his green dot), nothing public.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanEvent, applyEvent, blankState, noticeText, upsertNotice, handlePing, DAILY_CAP, MERGE_WINDOW_MS } from "../game-tracker.mjs";

const T0 = Date.parse("2026-12-10T17:00:00Z"); // 9:00 AM Pacific
const mem = () => { let st = null, chat = []; return { io: { getState: async () => st, setState: async (x) => { st = x; }, getChat: async () => chat, setChat: async (x) => { chat = x; } }, get st() { return st; }, get chat() { return chat; } }; };
let n = 0; const id = () => "id" + (++n);

test("cleanEvent: whitelist only, junk dropped, odd numbers rejected", () => {
  assert.deepEqual(cleanEvent({ event: "game_open", game: "webswan" }), { event: "game_open", game: "webswan" });
  assert.deepEqual(cleanEvent({ event: "game_open" }), { event: "game_open" });
  assert.deepEqual(cleanEvent({ event: "game_win", game: "sentinel", level: 2 }), { event: "game_win", game: "sentinel", level: 2 });
  assert.equal(cleanEvent({ event: "game_win" }), null, "a win needs a known game");
  assert.equal(cleanEvent({ event: "game_win", game: "hacked" }), null);
  assert.deepEqual(cleanEvent({ event: "quiz_done", score: 8, total: 10 }), { event: "quiz_done", score: 8, total: 10 });
  assert.equal(cleanEvent({ event: "quiz_done", score: 11, total: 10 }), null);
  assert.equal(cleanEvent({ event: "quiz_done", score: -1, total: 10 }), null);
  assert.equal(cleanEvent({ event: "quiz_done", score: "x", total: 10 }), null);
  assert.equal(cleanEvent({ event: "delete_everything" }), null);
  assert.equal(cleanEvent(null), null);
  assert.equal(cleanEvent("quiz_start"), null);
});

test("cleanEvent never carries personal data: extra fields (name, email, ip, ua) are not kept", () => {
  const ev = cleanEvent({ event: "quiz_start", name: "Dr X", email: "a@b.co", ip: "1.2.3.4", ua: "Mozilla", phone: "555" });
  assert.deepEqual(ev, { event: "quiz_start" });
});

test("applyEvent: counts per event, per day, wins per game, quiz average; input is not mutated", () => {
  const s0 = blankState(); const frozen = JSON.stringify(s0);
  let s = applyEvent(s0, { event: "game_open", game: "webswan" }, T0).state;
  s = applyEvent(s, { event: "game_win", game: "webswan", level: 1 }, T0).state;
  s = applyEvent(s, { event: "game_win", game: "sentinel", level: 3 }, T0).state;
  s = applyEvent(s, { event: "quiz_start" }, T0).state;
  s = applyEvent(s, { event: "quiz_done", score: 8, total: 10 }, T0).state;
  s = applyEvent(s, { event: "quiz_done", score: 6, total: 10 }, T0).state;
  assert.equal(JSON.stringify(s0), frozen);
  assert.deepEqual(s.total, { game_open: 1, game_play: 0, game_win: 2, quiz_start: 1, quiz_done: 2 });
  const d = s.days["2026-12-10"];
  assert.equal(d.game_win, 2); assert.deepEqual(d.wins, { webswan: 1, sentinel: 1 }); assert.equal(d.scoreSum, 14); assert.equal(d.scoreTotal, 20);
});

test("applyEvent: Pacific day rollover and the daily cap", () => {
  let s = blankState();
  for (let i = 0; i < DAILY_CAP; i++) s = applyEvent(s, { event: "quiz_start" }, T0).state;
  const over = applyEvent(s, { event: "quiz_start" }, T0);
  assert.equal(over.counted, false); assert.equal(over.state.total.quiz_start, DAILY_CAP);
  const next = applyEvent(s, { event: "quiz_start" }, T0 + 24 * 3600e3); // next day counts again
  assert.equal(next.counted, true);
  // 11:30 PM Pacific and 12:30 AM Pacific are different days
  const a = applyEvent(blankState(), { event: "quiz_start" }, Date.parse("2026-12-11T07:30:00Z")).state;
  const b = applyEvent(a, { event: "quiz_start" }, Date.parse("2026-12-11T08:30:00Z")).state;
  assert.deepEqual(Object.keys(b.days).sort(), ["2026-12-10", "2026-12-11"]);
});

test("applyEvent keeps only the last 60 days", () => {
  let s = blankState();
  for (let i = 0; i < 70; i++) s = applyEvent(s, { event: "game_open" }, T0 + i * 24 * 3600e3).state;
  assert.equal(Object.keys(s.days).length, 60);
});

test("noticeText: plain, today's numbers, latest play, all-time; no personal data", () => {
  let s = blankState();
  s = applyEvent(s, { event: "game_open", game: "webswan" }, T0).state;
  s = applyEvent(s, { event: "quiz_start" }, T0).state;
  s = applyEvent(s, { event: "quiz_done", score: 9, total: 10 }, T0 + 60e3).state;
  const t = noticeText(s, T0 + 60e3);
  assert.match(t, /Game & quiz activity today/);
  assert.match(t, /Puzzle game: 1 person opened it, 0 clicked letters, 0 puzzles solved/);
  assert.match(t, /Compliance quiz: 1 started, 1 finished, average score 90%/);
  assert.match(t, /Latest: someone finished the compliance quiz with 9 of 10 at 9:01 AM PT/);
  assert.match(t, /All time: 1 game opens, 0 played, 0 solved, 1 quiz starts, 1 finished/);
  assert.ok(!/@|\d{3}-\d{3}/.test(t));
});

test("upsertNotice: first play adds an assistant note; plays inside 10 min update it with a NEW id; later plays add a new one", () => {
  let chat = [{ id: "m1", at: new Date(T0 - 1e6).toISOString(), role: "assistant", text: "hello" }];
  chat = upsertNotice(chat, "one", T0, "a");
  assert.equal(chat.length, 2); assert.equal(chat[1].role, "assistant"); assert.equal(chat[1].kind, "game-tracker");
  chat = upsertNotice(chat, "two", T0 + 60e3, "b");
  assert.equal(chat.length, 2); assert.equal(chat[1].id, "b"); assert.equal(chat[1].text, "two");
  chat = upsertNotice(chat, "three", T0 + MERGE_WINDOW_MS + 120e3, "c");
  assert.equal(chat.length, 3); assert.equal(chat[2].text, "three");
  // a real Dispatch reply in between stops the merge (never overwrite someone else's message)
  chat = upsertNotice([...chat, { id: "r", at: new Date(T0 + MERGE_WINDOW_MS + 130e3).toISOString(), role: "assistant", text: "reply" }], "four", T0 + MERGE_WINDOW_MS + 140e3, "d");
  assert.equal(chat[chat.length - 1].text, "four"); assert.equal(chat[chat.length - 2].text, "reply");
  assert.equal(upsertNotice(Array.from({ length: 600 }, (_, i) => ({ id: "x" + i, at: "", role: "user" })), "z", T0, "n").length, 500);
});

test("handlePing end to end with in-memory storage", async () => {
  const m = mem();
  assert.equal((await handlePing({ event: "nope" }, T0, m.io, id)).status, 400);
  assert.equal(m.st, null, "a bad ping stores nothing");
  const r1 = await handlePing({ event: "quiz_start" }, T0, m.io, id);
  assert.equal(r1.status, 200); assert.equal(r1.body.counted, true);
  await handlePing({ event: "quiz_done", score: 7, total: 10 }, T0 + 120e3, m.io, id);
  assert.equal(m.st.total.quiz_done, 1);
  assert.equal(m.chat.length, 1, "two plays inside 10 minutes are one note");
  assert.match(m.chat[0].text, /1 started, 1 finished, average score 70%/);
  // a chat that fails to save must not lose the count or error the page
  const bad = mem(); bad.io.setChat = async () => { throw new Error("blob down"); };
  const r = await handlePing({ event: "game_open" }, T0, bad.io, id);
  assert.equal(r.status, 200); assert.equal(bad.st.total.game_open, 1);
});

test("function file: POST/OPTIONS only, origin allowlist, owner-only stats, no public read, not a scheduled function", () => {
  const f = fs.readFileSync(new URL("../../functions/game-ping.mjs", import.meta.url), "utf8");
  assert.match(f, /req\.method !== "POST"/);
  assert.match(f, /ORIGINS\.includes\(o\)\) return reply\(403/);
  assert.match(f, /action === "stats"[\s\S]{0,200}verifyOwner/);
  assert.ok(!/schedule\s*:/.test(f), "no cron: it runs only when someone plays");
  assert.ok(!/x-forwarded-for|client-ip|req\.headers\.get\("(user-agent|cookie)"\)/i.test(f), "no IP, user agent or cookie is read");
});

test("the two public pages ping only from the real site, only on real plays, and send no personal data", () => {
  for (const p of ["../../../../daily-task/spell.html", "../../../../daily-task/compliance-quiz.html"]) {
    let h; try { h = fs.readFileSync(new URL(p, import.meta.url), "utf8"); } catch (e) { continue; } // the Pages repo is a sibling checkout; skip if absent
    assert.match(h, /game-ping/);
    assert.match(h, /location\.hostname !== "taniad2169\.github\.io"\) return/, "no counting from previews, localhost or the editor");
    assert.ok(!/localStorage[^;]{0,60}(email|name|phone)/i.test(h.split("game-ping")[1] || ""));
  }
});
