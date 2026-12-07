// Dec 6 2026: tests for voice rollback (CSO: "Preserve the original voice ID for rollback" while auditioning
// new Spanish/Mexican-accented candidates for George). Same no-store-required shape as prompt-history.test.mjs
// -- these must never throw even when Blobs isn't reachable in this environment; they're not asserting the
// store round-trips, just that the functions are safe to call from the agent_voice / agent_voice_rollback
// handlers no matter what.
import test from "node:test";
import assert from "node:assert/strict";
import { recordVoiceVersion, getVoiceVersionHistory, getPreviousVoiceVersion, getOriginalVoiceVersion } from "../voice-history.mjs";

test("recordVoiceVersion: never throws, even with no store reachable", async () => {
  const key = "test-voice-" + Date.now();
  await assert.doesNotReject(recordVoiceVersion(key, "voice_abc123", { lang: "en" }));
});

test("recordVoiceVersion: recording an empty/missing voiceId is a no-op, not an error", async () => {
  const r = await recordVoiceVersion("test-voice-empty-" + Date.now(), "");
  assert.equal(r.recorded, false);
});

test("getVoiceVersionHistory / getPreviousVoiceVersion / getOriginalVoiceVersion: never throw for an agent with no history", async () => {
  const key = "an-agent-with-no-voice-history-" + Date.now();
  await assert.doesNotReject(getVoiceVersionHistory(key));
  await assert.doesNotReject(getPreviousVoiceVersion(key));
  await assert.doesNotReject(getOriginalVoiceVersion(key));
  assert.deepEqual(await getVoiceVersionHistory(key), []);
  assert.equal(await getPreviousVoiceVersion(key), null);
  assert.equal(await getOriginalVoiceVersion(key), null);
});
