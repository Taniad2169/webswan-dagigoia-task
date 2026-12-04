// Dec 5 2026: tests for the version-comparison + rollback piece of the prompt-architecture safeguards.
import test from "node:test";
import assert from "node:assert/strict";
import { diffVersions } from "../prompt-history.mjs";

test("diffVersions: identical text reports identical=true, delta=0", () => {
  const r = diffVersions("same text", "same text");
  assert.equal(r.identical, true);
  assert.equal(r.delta, 0);
});

test("diffVersions: reports the exact character delta and both lengths", () => {
  const r = diffVersions("short", "a much longer replacement string");
  assert.equal(r.identical, false);
  assert.equal(r.oldLength, 5);
  assert.equal(r.newLength, 32);
  assert.equal(r.delta, 27);
});

test("diffVersions: a shrink reports a negative delta", () => {
  const r = diffVersions("a much longer original string", "short");
  assert.equal(r.delta, -24);
});

test("diffVersions: never throws on null/undefined input", () => {
  assert.equal(diffVersions(null, undefined).identical, true);
  assert.equal(diffVersions(undefined, "x").delta, 1);
});
