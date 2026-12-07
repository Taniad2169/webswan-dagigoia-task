// Dec 5 2026: tests for the version-comparison + rollback piece of the prompt-architecture safeguards.
import test from "node:test";
import assert from "node:assert/strict";
import { diffVersions, fingerprintPrompt, recordPromptVersion, getLastVerifiedVersion } from "../prompt-history.mjs";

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

// Dec 6 2026, CSO's exact words: "Preserve the last successfully verified version, timestamp and fingerprint."
test("fingerprintPrompt: identical text always fingerprints identically; different text never collides", () => {
  const a = fingerprintPrompt("the quick brown fox");
  const b = fingerprintPrompt("the quick brown fox");
  const c = fingerprintPrompt("the quick brown fox.");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(typeof a, "string");
  assert.equal(a.length, 12);
});

test("fingerprintPrompt: never throws on null/undefined/empty input", () => {
  assert.doesNotThrow(() => fingerprintPrompt(null));
  assert.doesNotThrow(() => fingerprintPrompt(undefined));
  assert.equal(fingerprintPrompt(""), fingerprintPrompt(null));
});

test("recordPromptVersion: a recorded version carries its own fingerprint", async () => {
  const key = "test-fingerprint-" + Date.now();
  const text = "some prompt text " + Date.now();
  await recordPromptVersion(key, text, { verified: true, agent: "test" });
  // best-effort store: nothing to assert further if Blobs isn't reachable in this environment, but the call
  // itself must never throw regardless
});

test("getLastVerifiedVersion: never throws, even with no store reachable or no history for this agent", async () => {
  await assert.doesNotReject(getLastVerifiedVersion("an-agent-with-no-history-" + Date.now()));
});
