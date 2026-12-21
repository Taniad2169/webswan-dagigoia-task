import test from "node:test";
import assert from "node:assert/strict";
import { parseActions, parseAsk, parseNotify, cleanTasks, addTask, openTasksLine, pickTatianaBrain, cleanReport, tasksKey, WORKSPACE, STORE_NAME } from "../tatiana-assistant-core.mjs";
import { pickBrain } from "../alek-assistant-core.mjs";

test("action lines are pulled out of the answer and never shown to Tania as text", () => {
  const a = parseActions("Here is the plan.\n((ASK: Eva | to: a@b.com; subject: Hi; body: Hello))\n((FIND: 20 dentists in San Diego))\n((REPORT: Done the list))\n((NOTIFY: Mariska | 2026-12-28 07:00 | call Dr. X))\n((TASK: Follow up Friday))\nSee you.");
  assert.equal(a.text, "Here is the plan.\n\nSee you.");
  assert.deepEqual([a.ask.length, a.find.length, a.report.length, a.notify.length, a.task.length], [1, 1, 1, 1, 1]);
  assert.ok(!/\(\(/.test(a.text));
});

test("only Eva can be asked from this app, and an empty or unknown hand-off is refused out loud", () => {
  assert.equal(parseAsk("Eva | check my inbox").ok, true);
  assert.equal(parseAsk("Eva Lopez | x").who, "eva");
  const j = parseAsk("Jonathan | write a contract"); assert.equal(j.ok, false); assert.match(j.why, /only reach Eva/);
  assert.equal(parseAsk("Eva |   ").ok, false);
  assert.equal(parseAsk("no pipe here").ok, false);
  assert.equal(parseAsk("Mariska | hi").ok, false, "Mariska is reached with REPORT or NOTIFY, never with a free-form ASK");
});

test("a timed note for Mariska needs Tania's own words to name her, a real time, and the 5:00 AM to 8:30 PM window", () => {
  const ok = parseNotify("Mariska | 2026-12-28 07:00 | Call Dr. X", "Tell Mariska Monday at 7 AM to call Dr. X");
  assert.deepEqual([ok.ok, ok.date, ok.time], [true, "2026-12-28", "07:00"]);
  assert.equal(parseNotify("Mariska | 2026-12-28 07:00 | note", "remind me Monday at 7").ok, false, "Tania did not name Mariska");
  assert.equal(parseNotify("Eva | 2026-12-28 07:00 | note", "tell Mariska").ok, false, "only Mariska gets timed notes");
  assert.equal(parseNotify("Mariska | 2026-12-28 04:30 | note", "tell Mariska").ok, false, "before 5 AM");
  assert.equal(parseNotify("Mariska | 2026-12-28 21:00 | note", "tell Mariska").ok, false, "after 8:30 PM");
  assert.equal(parseNotify("Mariska | soon | note", "tell Mariska").ok, false);
  assert.equal(parseNotify("Mariska | 2026-12-28 07:00 |", "tell Mariska").ok, false);
});

test("her Tasks list: cleaned, capped, never the same open task twice", () => {
  assert.deepEqual(cleanTasks("nope"), []);
  let l = addTask([], "Call Dr. Campolo Friday");
  l = addTask(l, "call dr. campolo friday"); assert.equal(l.length, 1);
  l = addTask(l, "   "); assert.equal(l.length, 1);
  l[0].done = true; l = addTask(cleanTasks(l), "Call Dr. Campolo Friday"); assert.equal(l.length, 2, "a finished task can be added again");
  assert.match(openTasksLine(l), /^- Call Dr\. Campolo Friday$/);
  const many = cleanTasks(Array.from({ length: 300 }, (_, i) => ({ id: "id" + String(i).padStart(4, "0"), title: "t" + i })));
  assert.equal(many.length, 100);
  assert.equal(cleanTasks([{ title: "x".repeat(500) }])[0].title.length, 160);
  assert.equal(cleanReport("y".repeat(900)).length, 600);
});

test("outreach and office work goes to Claude; plain research goes to the web engine", () => {
  for (const t of ["Write a cold email to a dentist", "Find 20 leads in San Diego", "Check my inbox", "add a task", "ask Eva about my calendar"]) assert.equal(pickTatianaBrain(t, pickBrain), "claude", t);
  assert.equal(pickTatianaBrain("Find recipe jobs near me hiring", pickBrain), "perplexity");
});

test("her workspace is one name for Tania and a store that is not Aleksander's", () => {
  assert.equal(WORKSPACE, "tania"); assert.equal(STORE_NAME, "tatiana-assistant"); assert.notEqual(STORE_NAME, "alek-assistant");
  assert.equal(tasksKey(), "tasks:tania");
});
