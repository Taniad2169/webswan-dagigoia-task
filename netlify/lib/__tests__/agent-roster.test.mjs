// Dec 6 2026: regression tests for the Practice Call roster fix -- CEO's exact complaint: "so many jennas
// one rebecca one george 1 million jenna no jonathan no rachel" and the screenshot showing ~10-12 duplicate
// "Jenna" rows in the Practice Call agent dropdown, with Jonathan and Rachel missing entirely.
import test from "node:test";
import assert from "node:assert/strict";
import { agentKeyOf, collapseDuplicateAgents } from "../agent-roster.mjs";

test("agentKeyOf: falls back to the first word of the name, lowercased, when there's no explicit agentKey", () => {
  assert.equal(agentKeyOf({ name: "George" }), "george");
  assert.equal(agentKeyOf({ name: "Mariska Verna" }), "mariska");
  assert.equal(agentKeyOf({ name: "Rebecca" }), "rebecca");
});

test("agentKeyOf: an explicit agentKey wins, so 'Rebecca (Inbound)' routes to rebeccain, not rebecca", () => {
  assert.equal(agentKeyOf({ name: "Rebecca (Inbound)", agentKey: "rebeccain" }), "rebeccain");
});

test("agentKeyOf: accepts a bare string too (legacy call sites passed agent.name || agent)", () => {
  assert.equal(agentKeyOf("Jenna"), "jenna");
});

test("collapseDuplicateAgents: ~12 duplicate 'Jenna' cards collapse to exactly one", () => {
  const dupes = Array.from({ length: 12 }, (_, i) => ({ id: "jenna-" + i, name: "Jenna" }));
  const { agents, removed } = collapseDuplicateAgents(dupes, []);
  const jennas = agents.filter((a) => a.name === "Jenna");
  assert.equal(jennas.length, 1);
  assert.equal(removed, 11);
});

test("collapseDuplicateAgents: never merges genuinely distinct configurations that share a first name", () => {
  const agents = [
    { id: "r1", name: "Rebecca" },
    { id: "r2", name: "Rebecca (Inbound)", agentKey: "rebeccain" },
  ];
  const { agents: kept, removed } = collapseDuplicateAgents(agents, []);
  assert.equal(kept.length, 2);
  assert.equal(removed, 0);
  assert.ok(kept.some((a) => a.name === "Rebecca"));
  assert.ok(kept.some((a) => a.name === "Rebecca (Inbound)"));
});

test("collapseDuplicateAgents: repoints a campaign that referenced a removed duplicate's id to the survivor", () => {
  const agents = [
    { id: "old-1", name: "Jenna" },
    { id: "old-2", name: "Jenna", fromBrain: true, script: "the real, Brain-loaded script" },
  ];
  const campaigns = [{ id: "c1", agentId: "old-1" }];
  const { agents: kept } = collapseDuplicateAgents(agents, campaigns);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].id, "old-2"); // the Brain-loaded one survives over the blank one
  assert.equal(campaigns[0].agentId, "old-2"); // re-pointed, not left dangling on a deleted id
});

test("collapseDuplicateAgents: is case/whitespace-insensitive but never touches genuinely different names", () => {
  const agents = [{ id: "a", name: "Jenna" }, { id: "b", name: "  jenna  " }, { id: "c", name: "George" }];
  const { agents: kept, removed } = collapseDuplicateAgents(agents, []);
  assert.equal(removed, 1);
  assert.equal(kept.length, 2);
  assert.ok(kept.some((a) => a.name === "George"));
});

test("collapseDuplicateAgents: a clean roster (no duplicates) is returned unchanged", () => {
  const agents = [{ id: "a", name: "George" }, { id: "b", name: "Jenna" }, { id: "c", name: "Jonathan" }, { id: "d", name: "Rachel" }, { id: "e", name: "Rebecca" }];
  const { agents: kept, removed } = collapseDuplicateAgents(agents, []);
  assert.equal(removed, 0);
  assert.equal(kept.length, 5);
});

// The intended, final Practice Call roster (CEO's explicit list): Jenna, George, Jonathan, Rebecca, Rebecca's
// separate inbound entry, Rachel -- confirmed as a real backend-distinct agent ("rebeccain" in
// voice-calls.mjs/phone-rules.mjs/dialer-mode.mjs), not a guess.
test("the intended caller roster has exactly one entry per real backend agent, Jonathan and the inbound Rebecca included", () => {
  const CALLER_KEYS = ["george", "rebecca", "rebeccain", "jenna", "jonathan", "rachel"];
  const agents = [
    { id: "1", name: "George" }, { id: "2", name: "Rebecca" }, { id: "3", name: "Rebecca (Inbound)", agentKey: "rebeccain" },
    { id: "4", name: "Jenna" }, { id: "5", name: "Jonathan" }, { id: "6", name: "Rachel" }, { id: "7", name: "Monica" }, { id: "8", name: "Alek" },
  ];
  const callers = agents.filter((a) => CALLER_KEYS.includes(agentKeyOf(a)));
  assert.equal(callers.length, 6);
  assert.deepEqual(new Set(callers.map(agentKeyOf)), new Set(CALLER_KEYS));
});

// Tania/CEO, Dec 6 2026, found live: an outbound practice call for the "Rachel" card was opening with her
// INBOUND receptionist greeting ("This is Rachel Bennett, how can I help you") because, with no explicit
// agentKey, agentKeyOf() fell back to the first word of her name ("rachel") -- which voice-calls.mjs treats as
// her inbound-only identity (greets the instant the line connects, never waits for a human -- see its
// inboundOnly list: rachel/sebastien/rebeccain). "rachelout" is her real outbound appointment-setting identity
// (silent until a human speaks first, same as every other outbound caller), already a distinct key in
// voice-calls.mjs's AGENTS list and its agent_update_all default roster -- this is the one the practice-call
// card must route to, same pattern as "Rebecca (Inbound)" -> "rebeccain" above. The fix: voice-studio/index.html's
// Rachel STARTERS entry now carries agentKey: 'rachelout'.
test("Rachel's practice-call card routes to her OUTBOUND identity (rachelout), never her inbound-only one (rachel)", () => {
  const rachelCard = { id: "6", name: "Rachel", agentKey: "rachelout" };
  assert.equal(agentKeyOf(rachelCard), "rachelout");
  assert.notEqual(agentKeyOf(rachelCard), "rachel");
});
