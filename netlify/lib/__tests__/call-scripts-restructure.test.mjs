// The core Dec 5 2026 bug fix: restructure() must now REPLACE an agent's live HOW/SCRIPT/REBUTTALS blocks with
// current source every time, not leave stale live content alone forever once all three are present.
import test from "node:test";
import assert from "node:assert/strict";
import { restructure, CALL_BLOCKS, HOW_START, HOW_END, SCRIPT_START, SCRIPT_END, REB_START, REB_END, GEORGE_SPANISH_SCRIPT } from "../call-scripts.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { validateAssembledPrompt, PERMANENT_CHAR_HARD_CAP, PERMANENT_CHAR_TARGET } from "../prompt-safeguards.mjs";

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

// Dec 6 2026: the real root cause behind George's live defects (an unauthorized $799 pricing pitch and the
// retired "who handles compliance" question) was an orphaned, pre-refactor prompt block living BEFORE the
// managed HOW/SCRIPT/REBUTTALS blocks on his and Jenna's live Cartesia agents, left behind by an earlier
// refactor and never cleaned up by any sync. restructure() must strip it from "# WHO YOU ARE" up to wherever
// the real managed content starts, on every agent that has it -- and must never touch a HOW block that
// legitimately starts with similar-looking text but isn't the orphaned legacy block.
test("restructure(): strips an orphaned legacy '# WHO YOU ARE' block that precedes the managed blocks", () => {
  const legacy = `# WHO YOU ARE\nYou are George, calling about a $799 compliance package.\nAsk who handles compliance for the firm.\n`;
  const staleLive = `${legacy}\n${HOW_START}\nold how\n${HOW_END}\n\n${SCRIPT_START}\nold script\n${SCRIPT_END}\n\n${REB_START}\nold reb\n${REB_END}`;
  const out = restructure(staleLive, "george");
  assert.ok(!out.includes("$799"), "the orphaned legacy pricing pitch must be gone");
  assert.ok(!out.includes("who handles compliance"), "the orphaned legacy retired question must be gone");
  assert.ok(out.includes(CALL_BLOCKS.george[0]), "the real current HOW block must still be assembled from source");
});

// Dec 6 2026, CSO directive item #4 ("do not sacrifice bilingual functionality merely to meet the character
// limit"): George's Spanish script moved out of his static baked-in SCRIPT block into a per-call dynamic
// variable (spanish_script), mirroring Rebecca's already-proven campaign_script pattern -- this is a relocation
// of real content, not a cut, so the full Spanish text must still exist somewhere real and exported.
test("GEORGE_SPANISH_SCRIPT: the full Spanish script still exists as real content, just no longer baked into the static SCRIPT block", () => {
  assert.ok(GEORGE_SPANISH_SCRIPT.length > 1000, "the Spanish script must be real, substantial content, not a stub");
  assert.ok(GEORGE_SPANISH_SCRIPT.includes("Hola, habla George"), "the actual Spanish opening line must be preserved verbatim");
  assert.ok(!CALL_BLOCKS.george[1].includes("Hola, habla George"), "the static SCRIPT block must no longer bake in the Spanish text (it's sent per-call instead)");
});

// Dec 6 2026 master remediation, item #4: Rachel INBOUND was onboarded onto this architecture for the first
// time -- CALL_BLOCKS had no "rachel" entry at all before this, so restructure(live, "rachel") was always a
// silent no-op (the `if (!code) return text;` guard), which is exactly why her real live prompt (35,581 chars,
// confirmed Dec 6 2026) never got trimmed or verified and accumulated 11 duplicate research dumps. These tests
// guard both the onboarding itself and the inbound/outbound separation Tania was explicit about ("rachel should
// not mix her inbound script/prompt with her outbound script/prompt ever").
test("CALL_BLOCKS.rachel (inbound) now exists, separately from CALL_BLOCKS.rachelout (outbound)", () => {
  assert.ok(CALL_BLOCKS.rachel, "rachel (inbound) must have a managed source now");
  assert.ok(CALL_BLOCKS.rachelout, "rachelout (outbound) must still have its own, separate managed source");
  const [rHow, rScript, rReb] = CALL_BLOCKS.rachel;
  const [roHow, roScript, roReb] = CALL_BLOCKS.rachelout;
  assert.notEqual(rHow, roHow, "inbound and outbound HOW blocks must never be the same content");
  assert.notEqual(rScript, roScript, "inbound and outbound SCRIPT blocks must never be the same content");
  assert.notEqual(rReb, roReb, "inbound and outbound REBUTTALS blocks must never be the same content");
  // cross-contamination guard: outbound's mandatory appointment-setting objective must never appear in inbound,
  // and inbound's receptionist greeting must never appear in outbound
  assert.ok(!rHow.includes("Compliance Intelligence Director") || !rScript.includes("Jonathan Peters"), "sanity: inbound and outbound serve genuinely different jobs");
  assert.ok(roScript.includes("Jonathan") && !rScript.includes("secure a 10-minute consultation"), "outbound's appointment-setting objective must not leak into inbound's script");
  assert.ok(rScript.includes("Thank you for calling The WebSwan") && !roScript.includes("Thank you for calling The WebSwan"), "inbound's receptionist greeting must not leak into outbound's script");
});

test("CALL_BLOCKS.rachel: restructure() is no longer a no-op (the root cause of her Dec 6 2026 sync failure)", () => {
  const live = "some completely unmarked legacy live prompt with no managed blocks at all";
  const out = restructure(live, "rachel");
  assert.notEqual(out, live, "restructure() must actually do something for rachel now that she's onboarded");
});

// Dec 6 2026: for an agent with NO existing HOW_START/HOW_END markers at all (Rachel inbound and Rachel
// outbound both start from a completely unmarked legacy live prompt), restructure() can only ever APPEND the
// managed blocks on top of the old content -- it has no marker pair to cut the old body by. A full rebuild via
// withPhoneRules() (the same mechanism Voice Studio's manual "agent_prompt" save action already uses) is the
// correct one-time fix: it discards everything and reassembles a clean prompt from just the phone-rules header
// plus the current CALL_BLOCKS source, and that result must pass validateAssembledPrompt for both identities.
test("withPhoneRules() rebuild for rachel (inbound) produces a prompt under Cartesia's hard cap", () => {
  const full = withPhoneRules(CALL_BLOCKS.rachel.join("\n\n"), "rachel");
  const check = validateAssembledPrompt(full, { agentKey: "rachel" });
  assert.equal(check.overHardCap, false, "a from-scratch rebuild must never itself exceed the hard cap: " + check.reason);
  assert.equal(check.ok, true);
});

test("withPhoneRules() rebuild for rachelout (outbound) produces a prompt under Cartesia's hard cap", () => {
  const full = withPhoneRules(CALL_BLOCKS.rachelout.join("\n\n"), "rachelout");
  const check = validateAssembledPrompt(full, { agentKey: "rachelout" });
  assert.equal(check.overHardCap, false, "a from-scratch rebuild must never itself exceed the hard cap: " + check.reason);
  assert.equal(check.ok, true);
});

// Dec 6 2026 master remediation, items #1/#2 (Jenna) and #3 (Rebecca): both were trimmed toward the 24,000-char
// internal target while preserving every REBUTTALS category and HOW rule (no capability removed, only wording
// tightened). This is a regression guard against either prompt silently growing back past the hard cap over
// time as more content gets added -- it must keep failing loudly (ok: false) if that ever happens again, not
// pass silently the way Jenna's un-onboarded sync used to.
for (const key of ["jenna", "rebecca"]) {
  test(`withPhoneRules() rebuild for ${key} stays under the hard cap after the Dec 6 2026 trim`, () => {
    const full = withPhoneRules(CALL_BLOCKS[key].join("\n\n"), key);
    const check = validateAssembledPrompt(full, { agentKey: key });
    assert.equal(check.overHardCap, false, `${key} must never exceed the hard cap: ` + check.reason);
    assert.equal(check.ok, true);
  });
}
