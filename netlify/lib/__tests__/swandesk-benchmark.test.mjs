import test from "node:test";
import assert from "node:assert/strict";
import { SWANDESK_BENCHMARK } from "../swandesk-benchmark-knowledge.mjs";
import { AGENTS } from "../team.mjs";
const count = (hay, needle) => hay.split(needle).length - 1;
test("benchmark is wired once into the five office brains and no phone brains", () => {
  for (const k of ["gips", "sentinel", "claude", "sebastien", "dispatch"]) assert.equal(count(AGENTS[k].system, "SWANDESK AI BENCHMARK"), 1, k);
  for (const k of ["rebecca", "monica", "george", "rachel", "jenna", "jonathan", "alek"]) if (AGENTS[k]) assert.equal(count(AGENTS[k].system, "SWANDESK AI BENCHMARK"), 0, k);
});
test("benchmark has no email addresses, no free-for-WebSwan wording, no invented certifications", () => {
  assert.ok(!/[\w.-]+@[\w.-]+\.\w+/.test(SWANDESK_BENCHMARK));
  assert.match(SWANDESK_BENCHMARK, /WebSwan makes none of these claims/);
  assert.match(SWANDESK_BENCHMARK, /has no schedule, so it is OFF today/);
  assert.ok(SWANDESK_BENCHMARK.length < 4500);
});
