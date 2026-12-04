// The core Dec 5 2026 bug fix: restructure() must now REPLACE an agent's live HOW/SCRIPT/REBUTTALS blocks with
// current source every time, not leave stale live content alone forever once all three are present.
import test from "node:test";
import assert from "node:assert/strict";
import { restructure, CALL_BLOCKS, HOW_START, HOW_END, SCRIPT_START, SCRIPT_END, REB_START, REB_END } from "../call-scripts.mjs";

const [howSrc, scriptSrc, rebSrc] = CALL_BLOCKS.jenna;

test("restructure(): all 3 blocks present but STALE -- now gets refreshed from source (the actual bug fix)", () => {
  const staleLive = `### SOME HEADER\n\n${HOW_START}\nAN OLD, OUTDATED VERSION OF JENNA'S HOW BLOCK\n${HOW_END}\n\n${SCRIPT_START}\nold script text\n${SCRIPT_END}\n\n${REB_START}\nold rebuttals\n${REB_END}\n\n=== CORRECTIONS (your brain) ===\nsome coaching note Tania added by hand\n=== END OF TANIA'S COACHING NOTES ===`;
  const out = restructure(staleLive, "jenna");
  assert.ok(out.includes(howSrc), "the fresh HOW block from source must now be present");
  assert.ok(out.includes(scriptSrc), "the fresh SCRIPT block from source must now be present");
  assert.ok(out.includes(rebSrc), "the fresh REBUTTALS block from source must now be present");
  assert.ok(!out.includes("AN OLD, OUTDATED VERSION"), "the stale HOW content must be gone");
  assert.ok(!out.includes("old script text"), "the stale SCRIPT content must be gone");
  assert.ok(!out.includes("old rebuttals"), "the stale REBUTTALS content must be gone");
});

test("restructure(): coaching notes and other content outside the 3 managed blocks survive untouched", () => {
  const staleLive = `### SOME HEADER\n\n${HOW_START}\nold how\n${HOW_END}\n\n${SCRIPT_START}\nold script\n${SCRIPT_END}\n\n${REB_START}\nold reb\n${REB_END}\n\n=== CORRECTIONS (your brain) ===\nTania's approved coaching note, must never be deleted by a sync\n=== END OF TANIA'S COACHING NOTES ===`;
  const out = restructure(staleLive, "jenna");
  assert.ok(out.includes("Tania's approved coaching note, must never be deleted by a sync"), "coaching notes must survive a managed-block refresh");
});

test("restructure(): running it twice in a row is idempotent (stable output)", () => {
  const staleLive = `${HOW_START}\nold\n${HOW_END}\n\n${SCRIPT_START}\nold\n${SCRIPT_END}\n\n${REB_START}\nold\n${REB_END}`;
  const once = restructure(staleLive, "jenna");
  const twice = restructure(once, "jenna");
  assert.equal(once, twice, "re-running restructure on its own output must change nothing further");
});

test("restructure(): a missing block is still filled in exactly as before (unchanged pre-existing behavior)", () => {
  const live = `${SCRIPT_START}\nold script\n${SCRIPT_END}\n\n${REB_START}\nold reb\n${REB_END}`; // HOW is missing entirely
  const out = restructure(live, "jenna");
  assert.ok(out.includes(howSrc), "the missing HOW block must be inserted from source");
  assert.ok(out.includes(scriptSrc), "SCRIPT must also be refreshed from source");
  assert.ok(out.includes(rebSrc), "REBUTTALS must also be refreshed from source");
});

test("restructure(): an unknown agent key returns the text completely unchanged", () => {
  const live = "anything at all";
  assert.equal(restructure(live, "not_a_real_key"), live);
});
