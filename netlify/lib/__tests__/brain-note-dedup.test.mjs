// Dec 6 2026 master remediation directive item #5 ("stop uncontrolled research accumulation, ecosystem-wide"):
// Rachel inbound's live prompt was found carrying 11 near-identical "NICHE COMPLIANCE STATES" research dumps
// before her Dec 4 2026 addBrainNote() dedup fix. That scheduled-job path already had a guard (replacePrefix);
// Brain Room's own manual "add a note" UI action (team.mjs's brain_add) had none at all. noteFingerprint() /
// isDuplicateNote() are the shared, pure, store-free helpers both paths now use so neither can silently refill
// the exact bloat the Dec 4 fix was meant to retire.
import test from "node:test";
import assert from "node:assert/strict";
import { noteFingerprint, isDuplicateNote } from "../team.mjs";

test("noteFingerprint: case-insensitive, first 60 characters only", () => {
  const a = "Texas is a current enforcement hot-spot because its Attorney General...";
  const b = "TEXAS IS A CURRENT ENFORCEMENT HOT-SPOT BECAUSE ITS attorney general is different from here on out";
  assert.equal(noteFingerprint(a), noteFingerprint(b));
});

test("isDuplicateNote: flags a near-identical note already in the list", () => {
  const list = [{ id: "1", note: "Texas is a current enforcement hot-spot because its Attorney General is actively leading consumer-protection actions." }];
  const nearDup = "Texas is a current enforcement hot-spot because its Attorney General is actively running different cases.";
  assert.equal(isDuplicateNote(list, nearDup), true);
});

test("isDuplicateNote: does not flag a genuinely different note", () => {
  const list = [{ id: "1", note: "Texas is a current enforcement hot-spot because its Attorney General is active." }];
  assert.equal(isDuplicateNote(list, "Maryland's cure period runs out in April 2027."), false);
});

test("isDuplicateNote: empty list never flags anything", () => {
  assert.equal(isDuplicateNote([], "any note at all"), false);
});

test("isDuplicateNote: tolerant of malformed entries (no note field, null, etc.)", () => {
  const list = [{ id: "1" }, null, { id: "2", note: null }];
  assert.equal(isDuplicateNote(list, "a brand new note"), false);
});
