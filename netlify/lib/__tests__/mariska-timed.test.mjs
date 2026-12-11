import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runActions, mentionsMariska, deliverySlot, MARISKA_NOTE_WINDOW, actionsHelp } from "../agent-actions.mjs";

const tomorrow = () => { const d = new Date(Date.now() + 2 * 864e5); return d.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); };

test("mentionsMariska: only when Tania's own words name her", () => {
  assert.equal(mentionsMariska("baby remind me Monday 7 am through Mariska"), true);
  assert.equal(mentionsMariska("let mariska know"), true);
  assert.equal(mentionsMariska("remind me to call the attorneys Monday"), false);
  assert.equal(mentionsMariska(""), false);
  assert.equal(mentionsMariska(undefined), false);
});

test("a timed note to Mariska is refused unless Tania named Mariska, and never delivered now", async () => {
  const r = await runActions("sebastien", "Done. ((NOTIFY: Mariska | " + tomorrow() + " 07:00 | call the attorneys))", { taniaText: "remind me to call the attorneys" });
  assert.match(r.text, /you didn't ask me to notify her/);
  assert.equal(r.deferredMariska, false);
});

test("a timed note refuses bad targets, bad times, past times and times outside 5:00 AM - 8:30 PM", async () => {
  const ask = "tell mariska to remind me";
  const t = (line) => runActions("eva", line, { taniaText: ask });
  assert.match((await t("((NOTIFY: Jonathan | " + tomorrow() + " 07:00 | x))")).text, /only go to Mariska/);
  assert.match((await t("((NOTIFY: Mariska | soon | x))")).text, /clear day, time and note/);
  assert.match((await t("((NOTIFY: Mariska | " + tomorrow() + " 07:00 | ))")).text, /clear day, time and note/);
  assert.match((await t("((NOTIFY: Mariska | " + tomorrow() + " 21:00 | x))")).text, /between 5:00 AM and 8:30 PM/);
  assert.match((await t("((NOTIFY: Mariska | " + tomorrow() + " 04:30 | x))")).text, /between 5:00 AM and 8:30 PM/);
  assert.match((await t("((NOTIFY: Mariska | 2020-01-02 07:00 | x))")).text, /already passed|didn't make sense/);
  assert.equal(MARISKA_NOTE_WINDOW.from, 300); assert.equal(MARISKA_NOTE_WINDOW.to, 1230);
});

test("delivery slot is the first half hour at or after the requested time, never before", () => {
  const at = (iso) => deliverySlot(new Date(iso)).toISOString();
  assert.equal(at("2026-12-14T15:00:00Z"), "2026-12-14T15:00:00.000Z"); // 7:00 AM PT stays 7:00
  assert.equal(at("2026-12-14T15:10:00Z"), "2026-12-14T15:30:00.000Z"); // 7:10 -> 7:30, not earlier
  assert.equal(at("2026-12-14T15:31:00Z"), "2026-12-14T16:00:00.000Z");
});

test("every agent is taught the NOTIFY line and the not-before rule", () => {
  const h = actionsHelp("sebastien");
  assert.match(h, /\(\(NOTIFY: Mariska \|/);
  assert.match(h, /INSTANTLY/);
  assert.match(h, /If Tania did not name Mariska, never send Mariska anything/);
});

test("code paths: Mariska hears only when named; timed notes are swept by team-schedule, not delivered early", () => {
  const tm = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.match(tm, /const mariskaNamed = /);
  assert.equal((tm.match(/mariskaNamed\) try \{ await tellMariska\(|mariskaNamed\) try \{ await tellMariska\(/g) || []).length, 3);
  assert.match(tm, /deferredMariska/);
  const ts = fs.readFileSync(new URL("../../functions/team-schedule.mjs", import.meta.url), "utf8");
  assert.match(ts, /"mariska-notes"/);
  assert.match(ts, /Date\.parse\(n\.at\) <= Date\.now\(\)/, "never delivered before its time");
  assert.match(ts, /n\.status === "pending"/, "each note once");
  assert.match(ts, /export const config = \{ schedule: "\*\/30 13-23,0-4 \* \* \*" \};/, "no new schedule, same half-hourly job");
});

test("team page: opening an agent lands on the last message above the message field, and never fights Tania's own scrolling", () => {
  const h = fs.readFileSync(new URL("../../../team/index.html", import.meta.url), "utf8");
  assert.match(h, /function landAtLastMessage\(k\)/);
  assert.match(h, /landAtLastMessage\(k\);\n\}/, "called at the end of openAgent");
  assert.match(h, /m\.scrollTop = m\.scrollHeight; f\.scrollIntoView\(\{ block: "end"/);
  assert.match(h, /\["wheel", "touchstart", "keydown", "mousedown"\]/, "her own scroll/tap/key cancels the re-landing");
});
