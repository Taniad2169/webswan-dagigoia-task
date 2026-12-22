import test from "node:test";
import assert from "node:assert/strict";
import { searchWords, scoreLead } from "../call-data.mjs";

const leads = [
  { id: "1", company: "Darsine Medical Group", contact: "Dr. Marie Darsine", phone: "(305) 555-0142", state: "FL" },
  { id: "2", company: "RW Family Practice", contact: "Dr. Robert Wells", phone: "(713) 555-0199", state: "TX", notes: "called twice" },
  { id: "3", company: "Smile Dental", contact: "Dr. Ann Lee", phone: "(619) 555-0100", state: "CA" },
];
const best = (q) => { const w = searchWords(q); return leads.map((l) => ({ l, s: scoreLead(l, w) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.l.id); };

test("titles and filler words are ignored, so 'find dr darsine' searches for Darsine", () => {
  assert.deepEqual(searchWords("find Dr. Darsine please"), ["darsine"]);
});
test("a doctor's name finds the practice and the contact", () => { assert.equal(best("find dr darsine")[0], "1"); });
test("a business name alone finds it, no state, address or phone needed", () => { assert.equal(best("rw family practice")[0], "2"); });
test("any one word matches", () => { assert.equal(best("wells")[0], "2"); assert.equal(best("dental")[0], "3"); });
test("a close spelling still finds the lead", () => { assert.equal(best("darcine")[0], "1"); assert.equal(best("dr welles")[0], "2"); });
test("part of the phone number finds it", () => { assert.equal(best("0142")[0], "1"); });
test("a word that matches nothing returns nothing, not a random lead", () => { assert.deepEqual(best("zzzqx"), []); });

test("Darsine finds Dastine: a word of 7+ letters may be off by two letters", () => {
  const rw = { id: "9", company: "RW Family Practice", contact: "Wilnard Dastine", phone: "407-420-7374", website: "https://www.rwfamilypractice.com/" };
  assert.ok(scoreLead(rw, searchWords("find dr darsine")) > 0);
  assert.ok(scoreLead(rw, searchWords("RW family practice")) >= 4);
  assert.equal(scoreLead(rw, searchWords("dardaine")), 0);
});

test("Dispatch has the real WorkPilot links and is told never to guess one", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../team.mjs", import.meta.url), "utf8");
  assert.ok(src.includes("WORKPILOT BUTTONS AND THEIR REAL LINKS"));
  assert.ok(src.includes("Compliance Audit https://taniad2169.github.io/Daily-task/webswan-audit-command-center.html"));
  assert.ok(src.includes("NEVER web-search for it, NEVER guess a link"));
});
