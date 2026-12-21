import test from "node:test";
import assert from "node:assert/strict";
import { ALEK_EMAIL, LIMITS, newTurnId, dayPart, isTurnId, turnKey, turnPrefix, cleanText, pickBrain, buildMessages, settleStale, summarize, parseDrafts } from "../alek-assistant-core.mjs";
import { OWNERS } from "../auth.mjs";
import fs from "node:fs";

test("turn ids sort by time, are valid, and the key sits under his own prefix", () => {
  const a = newTurnId(new Date("2026-12-21T05:00:01Z"), "aaaaaa"), b = newTurnId(new Date("2026-12-21T05:00:02Z"), "aaaaaa");
  assert.ok(a < b && isTurnId(a) && isTurnId(b));
  assert.equal(dayPart(new Date("2026-12-21T05:00:01Z")), "20261221");
  assert.ok(turnKey("AlekReid45@Gmail.com", a).startsWith(turnPrefix("alekreid45@gmail.com")));
  assert.ok(!isTurnId("../../etc") && !isTurnId("") && !isTurnId(null));
});

test("his email is his own and is not an owner email (scoped access only)", () => {
  assert.equal(ALEK_EMAIL, "alekreid45@gmail.com");
  assert.ok(!OWNERS.includes(ALEK_EMAIL));
});

test("text is cleaned and capped", () => {
  assert.equal(cleanText("  hi\u0000 there \r\n "), "hi there");
  assert.equal(cleanText("x".repeat(LIMITS.text + 500)).length, LIMITS.text);
  assert.equal(cleanText(null), "");
});

test("writing goes to Claude, live research to Perplexity, everything else to Claude", () => {
  assert.equal(pickBrain("Draft a reply to my landlord about the deposit"), "claude");
  assert.equal(pickBrain("write a text to my foreman"), "claude");
  assert.equal(pickBrain("find electrician apprentice jobs near me"), "perplexity");
  assert.equal(pickBrain("what grants exist for new electricians in Georgia"), "perplexity");
  assert.equal(pickBrain("quiz me on box fill"), "claude");
});

test("context is only finished turns, oldest first, capped, and ends with the new question", () => {
  const turns = [];
  for (let i = 1; i <= 14; i++) turns.push({ id: "20261221-0000" + String(i).padStart(2, "0") + "-aaa", ask: "q" + i, answer: "a" + i, status: "done" });
  turns.push({ id: "20261221-000099-aaa", ask: "pending one", answer: "", status: "pending" });
  const cur = { id: "20261221-000100-aaa", ask: "  new question  " };
  const m = buildMessages(turns, cur);
  assert.equal(m.length, LIMITS.context * 2 + 1);
  assert.deepEqual(m[m.length - 1], { role: "user", content: "new question" });
  assert.equal(m[0].content, "q5");
  assert.ok(!m.some((x) => x.content === "pending one"));
  assert.ok(m.every((x, i) => x.role === (i % 2 === 0 ? "user" : "assistant")));
});

test("a stuck turn becomes an error instead of spinning forever", () => {
  const t = { id: "x", status: "pending", at: "2026-12-21T00:00:00Z" };
  assert.equal(settleStale(t, Date.parse("2026-12-21T00:05:00Z")).status, "pending");
  const s = settleStale(t, Date.parse("2026-12-21T00:30:00Z"));
  assert.equal(s.status, "error"); assert.equal(s.seen, false);
});

test("the green dot counts finished-but-unseen turns, not running or seen ones", () => {
  const now = Date.parse("2026-12-21T00:01:00Z");
  const turns = [
    { id: "20261221-000001-aaa", ask: "a", status: "done", answer: "x", at: "2026-12-21T00:00:00Z", seen: true },
    { id: "20261221-000002-aaa", ask: "b", status: "done", answer: "y", at: "2026-12-21T00:00:10Z", seen: false },
    { id: "20261221-000003-aaa", ask: "c", status: "error", answer: "z", at: "2026-12-21T00:00:20Z", seen: false },
    { id: "20261221-000004-aaa", ask: "d", status: "pending", answer: "", at: "2026-12-21T00:00:30Z", seen: false },
  ];
  const r = summarize(turns, now);
  assert.equal(r.unseen, 2); assert.equal(r.pending, 1); assert.equal(r.turns.length, 4);
  assert.deepEqual(r.turns.map((t) => t.id), turns.map((t) => t.id));
});

test("draft blocks parse into email, text and letter cards", () => {
  const a = "Here you go.\n===DRAFT email===\nSubject: Hello\nHi Sam,\nThanks.\n===END===\nand\n===DRAFT text===\nrunning 10 late\n===END===";
  const d = parseDrafts(a);
  assert.equal(d.length, 2); assert.equal(d[0].type, "email"); assert.ok(d[0].body.startsWith("Subject: Hello")); assert.equal(d[1].body, "running 10 late");
  assert.deepEqual(parseDrafts("no drafts here"), []);
});

test("the API lets in only his email beyond the owners, never sends, and the worker is guarded by the job key", () => {
  const api = fs.readFileSync(new URL("../../functions/alek-assistant.mjs", import.meta.url), "utf8");
  const bg = fs.readFileSync(new URL("../../functions/alek-assistant-background.mjs", import.meta.url), "utf8");
  assert.ok(/verifyOwner\(req, \[ALEK_EMAIL\]\)/.test(api));
  assert.ok(!/sendMessage|gmail\.googleapis|messages\/send/i.test(api + bg), "the assistant must never send mail or texts");
  assert.ok(/x-job-key/.test(bg) && /status: 403/.test(bg));
  assert.ok(/-background/.test("alek-assistant-background.mjs"));
});
