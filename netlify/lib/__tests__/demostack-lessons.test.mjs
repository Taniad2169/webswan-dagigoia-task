import test from "node:test";
import assert from "node:assert/strict";
import { DEMOSTACK_LESSONS } from "../demostack-knowledge.mjs";
import { AGENTS } from "../team.mjs";
const count = (hay, needle) => hay.split(needle).length - 1;
test("Demostack lessons are wired once into Sebastien, Sentinel, Claudie Boo and Mitsouko, and into no phone brain", () => {
  for (const k of ["sebastien", "sentinel", "claude", "mitsouko"]) assert.equal(count(AGENTS[k].system, "DEMOSTACK LANDING PAGE LESSONS"), 1, k);
  for (const k of ["rebecca", "monica", "george", "rachel", "jenna", "jonathan", "alek", "gips", "dispatch"]) if (AGENTS[k]) assert.equal(count(AGENTS[k].system, "DEMOSTACK LANDING PAGE LESSONS"), 0, k);
});
test("Demostack lessons stay honest: no email addresses, no promises, no invented prices, the SwanDesk form status is stated correctly", () => {
  assert.ok(!/[\w.-]+@[\w.-]+\.\w+/.test(DEMOSTACK_LESSONS));
  assert.ok(!/\$\d/.test(DEMOSTACK_LESSONS), "no dollar amounts");
  assert.match(DEMOSTACK_LESSONS, /Prices are not on the page/);
  assert.match(DEMOSTACK_LESSONS, /never repeat their numbers as WebSwan facts/);
  assert.match(DEMOSTACK_LESSONS, /NOT confirmed as available to agencies/);
  assert.match(DEMOSTACK_LESSONS, /live since Dec 29 2026/);
  assert.doesNotMatch(DEMOSTACK_LESSONS, /Nothing about it is live yet/);
  assert.match(DEMOSTACK_LESSONS, /never "free"/);
  assert.equal((DEMOSTACK_LESSONS.match(/\bfree\b/gi) || []).length, 1, "the word free appears only inside the never-free rule");
  assert.ok(DEMOSTACK_LESSONS.length < 4600, "length " + DEMOSTACK_LESSONS.length);
});
