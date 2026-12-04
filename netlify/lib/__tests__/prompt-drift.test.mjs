import test from "node:test";
import assert from "node:assert/strict";
import { compareLiveToSource } from "../prompt-drift.mjs";
import { CALL_BLOCKS, HOW_START, HOW_END, SCRIPT_START, SCRIPT_END, REB_START, REB_END } from "../call-scripts.mjs";

const [howSrc, scriptSrc, rebSrc] = CALL_BLOCKS.jenna;

test("compareLiveToSource: live text with no managed blocks at all -> allBlocksPresent false, not stale", () => {
  const r = compareLiveToSource("### SOME OTHER HEADER\njust some unrelated live content\n", "jenna");
  assert.equal(r.hasSource, true);
  assert.equal(r.allBlocksPresent, false);
  assert.equal(r.stale, false); // missing, not stale -- restructure() will fill it in on next sync
});

test("compareLiveToSource: live text with the CURRENT source blocks -> matches, not stale", () => {
  const live = `### HEADER\n\n${howSrc}\n\n${scriptSrc}\n\n${rebSrc}\n\n=== coaching notes ===`;
  const r = compareLiveToSource(live, "jenna");
  assert.equal(r.allBlocksPresent, true);
  assert.equal(r.allBlocksMatch, true);
  assert.equal(r.stale, false);
});

test("compareLiveToSource: this is the Dec 4 bug's exact signature -- all 3 blocks present but STALE (edited source since)", () => {
  // Simulate George/Jenna's real situation: the live HOW block is an older version, but SCRIPT/REBUTTALS match today's source.
  const staleHow = howSrc.replace(/This .*/s, "") + "\n" + HOW_END; // a deliberately different (stale) HOW block, same markers
  const live = `### HEADER\n\n${HOW_START}\nSOME OLDER VERSION OF THE HOW BLOCK, NOT TODAY'S\n${HOW_END}\n\n${scriptSrc}\n\n${rebSrc}\n\n=== coaching notes ===`;
  const r = compareLiveToSource(live, "jenna");
  assert.equal(r.allBlocksPresent, true, "all 3 markers are there live");
  assert.equal(r.allBlocksMatch, false, "the HOW block content no longer matches source");
  assert.equal(r.blocks.how.matches, false);
  assert.equal(r.blocks.script.matches, true);
  assert.equal(r.blocks.rebuttals.matches, true);
  assert.equal(r.stale, true, "present-but-mismatched is exactly the drift condition");
});

test("compareLiveToSource: an unknown agent key with no CALL_BLOCKS entry returns hasSource=false, nothing else asserted", () => {
  const r = compareLiveToSource("anything", "not_a_real_agent_key");
  assert.equal(r.hasSource, false);
});

test("compareLiveToSource: reports overTarget/overHardCap off real total length", () => {
  const live = "x".repeat(31000);
  const r = compareLiveToSource(live, "jenna");
  assert.equal(r.overTarget, true);
  assert.equal(r.overHardCap, true);
});
