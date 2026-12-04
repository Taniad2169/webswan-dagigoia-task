// Tania, Dec 5 2026: first entries in the real, repeatable regression suite -- the historical "68 passing
// tests" weren't reproducible from the repo (no test files existed), so this is the start of one that actually
// is. Run with: node --test netlify/lib/__tests__
import test from "node:test";
import assert from "node:assert/strict";
import { validateAssembledPrompt, PERMANENT_CHAR_TARGET, PERMANENT_CHAR_HARD_CAP } from "../prompt-safeguards.mjs";

test("validateAssembledPrompt: well under target is ok, no warnings", () => {
  const r = validateAssembledPrompt("x".repeat(1000), { agentKey: "jenna" });
  assert.equal(r.ok, true);
  assert.equal(r.overTarget, false);
  assert.equal(r.overHardCap, false);
  assert.equal(r.length, 1000);
});

test("validateAssembledPrompt: between the 24k target and the 30k hard cap is ok but flagged", () => {
  const r = validateAssembledPrompt("x".repeat(PERMANENT_CHAR_TARGET + 1000), { agentKey: "george" });
  assert.equal(r.ok, true); // still allowed to save
  assert.equal(r.overTarget, true);
  assert.equal(r.overHardCap, false);
  assert.match(r.reason, /exceeds the 24000-char internal target/);
});

test("validateAssembledPrompt: over the 30k hard cap is refused", () => {
  const r = validateAssembledPrompt("x".repeat(PERMANENT_CHAR_HARD_CAP + 634), { agentKey: "george" });
  assert.equal(r.ok, false);
  assert.equal(r.overHardCap, true);
  assert.match(r.reason, /exceeds the 30000-char Cartesia hard cap by 634/);
});

test("validateAssembledPrompt: exactly at the hard cap is still ok (not over)", () => {
  const r = validateAssembledPrompt("x".repeat(PERMANENT_CHAR_HARD_CAP), {});
  assert.equal(r.ok, true);
  assert.equal(r.overHardCap, false);
});

test("validateAssembledPrompt: George's real Dec 4 live number (30,634) is correctly refused", () => {
  const r = validateAssembledPrompt("x".repeat(30634), { agentKey: "george" });
  assert.equal(r.ok, false);
  assert.equal(r.length - r.hardCap, 634);
});

test("validateAssembledPrompt: Rachel's real Dec 4 live number (35,581) is correctly refused", () => {
  const r = validateAssembledPrompt("x".repeat(35581), { agentKey: "rachel" });
  assert.equal(r.ok, false);
  assert.equal(r.length - r.hardCap, 5581);
});
