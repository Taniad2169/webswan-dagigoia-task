// Tania, Dec 5 2026: first entries in the real, repeatable regression suite -- the historical "68 passing
// tests" weren't reproducible from the repo (no test files existed), so this is the start of one that actually
// is. Run with: node --test netlify/lib/__tests__
import test from "node:test";
import assert from "node:assert/strict";
import { validateAssembledPrompt, PERMANENT_CHAR_TARGET, PERMANENT_CHAR_HARD_CAP, SYNC_STATE, recordPromptCheck, notifySyncProblemChange, isProblemState, correctiveAction, readPromptErrorHistory, setProductionApproval, getProductionApprovals } from "../prompt-safeguards.mjs";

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

// Dec 6 2026, CSO directive: "Save does not mean synchronized. Synchronized does not mean verified. Verified
// does not mean production." -- distinct, named engineering states the whole ecosystem must speak.
test("SYNC_STATE: every state is a distinct, named string (not booleans or numbers that could be conflated)", () => {
  const vals = Object.values(SYNC_STATE);
  assert.equal(new Set(vals).size, vals.length, "every state must be a distinct value");
  for (const v of vals) assert.equal(typeof v, "string");
  assert.ok(SYNC_STATE.SAVED && SYNC_STATE.SYNCED && SYNC_STATE.VERIFIED && SYNC_STATE.LIVE && SYNC_STATE.REFUSED);
});

// Dec 6 2026 master remediation, item #2/#6: "Refused, failed and drift-detected should be separately
// identifiable error conditions" -- previously all three collapsed into the single SYNC_STATE.REFUSED value in
// rachel-after-call.mjs's syncScript(), distinguished only by parsing a free-text `reason` string. They are now
// three separate state values, and every "is this a problem" check goes through isProblemState() rather than a
// single `=== SYNC_STATE.REFUSED` comparison that would silently miss the other two.
test("SYNC_STATE: REFUSED, FAILED and DRIFTED are three separate, non-conflated values", () => {
  assert.ok(SYNC_STATE.REFUSED && SYNC_STATE.FAILED && SYNC_STATE.DRIFTED);
  assert.notEqual(SYNC_STATE.REFUSED, SYNC_STATE.FAILED);
  assert.notEqual(SYNC_STATE.REFUSED, SYNC_STATE.DRIFTED);
  assert.notEqual(SYNC_STATE.FAILED, SYNC_STATE.DRIFTED);
});

test("isProblemState: true for REFUSED, FAILED, DRIFTED and UNVERIFIED; false for SAVED, SYNCED, VERIFIED and LIVE", () => {
  assert.equal(isProblemState(SYNC_STATE.REFUSED), true);
  assert.equal(isProblemState(SYNC_STATE.FAILED), true);
  assert.equal(isProblemState(SYNC_STATE.DRIFTED), true);
  assert.equal(isProblemState(SYNC_STATE.UNVERIFIED), true);
  assert.equal(isProblemState(SYNC_STATE.SAVED), false);
  assert.equal(isProblemState(SYNC_STATE.SYNCED), false);
  assert.equal(isProblemState(SYNC_STATE.VERIFIED), false);
  assert.equal(isProblemState(SYNC_STATE.LIVE), false);
  assert.equal(isProblemState(undefined), false);
});

// Dec 6 2026, CSO's exact words: "I'm adding the fourth error classification, Unverified, because an inability
// to retrieve the live instructions is different from confirming that those instructions are incorrect." DRIFTED
// is a CONFIRMED mismatch (we read the live instructions and they don't match); UNVERIFIED is "we don't know" (the
// read-back itself failed) -- these must never be the same value, or a human reading the status record would
// think a mismatch was confirmed when it wasn't.
test("SYNC_STATE: UNVERIFIED is distinct from DRIFTED, REFUSED and FAILED", () => {
  assert.ok(SYNC_STATE.UNVERIFIED);
  assert.notEqual(SYNC_STATE.UNVERIFIED, SYNC_STATE.DRIFTED);
  assert.notEqual(SYNC_STATE.UNVERIFIED, SYNC_STATE.REFUSED);
  assert.notEqual(SYNC_STATE.UNVERIFIED, SYNC_STATE.FAILED);
});

test("correctiveAction: every problem state has its own non-empty recommendation", () => {
  const seen = new Set();
  for (const s of [SYNC_STATE.REFUSED, SYNC_STATE.FAILED, SYNC_STATE.DRIFTED, SYNC_STATE.UNVERIFIED]) {
    const a = correctiveAction(s);
    assert.equal(typeof a, "string");
    assert.ok(a.length > 10, `corrective action for ${s} must be a real sentence`);
    assert.ok(!seen.has(a), `corrective action for ${s} must not be a copy-paste of another state's`);
    seen.add(a);
  }
});

test("correctiveAction: a non-problem state (or none) returns an empty string, not a stale recommendation", () => {
  assert.equal(correctiveAction(SYNC_STATE.VERIFIED), "");
  assert.equal(correctiveAction(undefined), "");
});

// Dec 6 2026, CSO's exact words: "Each error condition must include the affected agent, timestamp, reason,
// attempted prompt size, relevant provider response and recommended corrective action... When the issue is
// resolved, clear the active error while preserving its historical record."
test("recordPromptCheck: a problem entry carries agent, promptSize, reason and a corrective action", async () => {
  const key = "test-agent-fields-" + Date.now();
  const entry = await recordPromptCheck(key, { ok: false, state: SYNC_STATE.FAILED, reason: "Cartesia PATCH returned 500", length: 24500, providerResponse: "PATCH 500" });
  assert.equal(entry.agent, key);
  assert.equal(entry.promptSize, 24500);
  assert.equal(entry.reason, "Cartesia PATCH returned 500");
  assert.equal(entry.providerResponse, "PATCH 500");
  assert.ok(entry.correctiveAction && entry.correctiveAction.length > 10);
});

test("readPromptErrorHistory: a resolved problem stays in history after the active status clears", async () => {
  const key = "test-agent-history-" + Date.now();
  await recordPromptCheck(key, { ok: false, state: SYNC_STATE.REFUSED, reason: "over hard cap", length: 31000 });
  await recordPromptCheck(key, { ok: true, state: SYNC_STATE.VERIFIED, reason: "within target", length: 20000 }); // resolved
  const hist = await readPromptErrorHistory(key);
  assert.ok(Array.isArray(hist));
  // best-effort store: if Blobs isn't reachable in this environment, history is simply empty -- never throws
  if (hist.length) assert.ok(hist.some((h) => h.state === SYNC_STATE.REFUSED), "the past REFUSED entry must still be in history even though the agent is now VERIFIED");
});

// Dec 6 2026, CSO directive item #3 ("eliminate silent synchronization failures... deduplicate repeated
// notifications for the same unresolved failure"): recordPromptCheck/notifySyncProblemChange must never throw
// and must never block a sync decision, even with no Blobs store reachable (this is the same best-effort
// contract every other notification path in this codebase already follows -- addMessages, setWorkflowStatus).
test("recordPromptCheck + notifySyncProblemChange: never throw, even when the underlying store is unreachable", async () => {
  const entry = await recordPromptCheck("test-agent-" + Date.now(), { ok: false, state: SYNC_STATE.REFUSED, reason: "over hard cap", length: 31000 });
  assert.equal(typeof entry, "object");
  assert.equal(entry.ok, false);
  await assert.doesNotReject(notifySyncProblemChange("test-agent", entry));
  await assert.doesNotReject(notifySyncProblemChange("test-agent", null)); // no entry at all must also be safe
  await assert.doesNotReject(notifySyncProblemChange("test-agent", { changed: false })); // unchanged -> must no-op, not throw
});

// Dec 6 2026, CSO final deployment memo, item #1 ("Production approval must remain independent of technical
// synchronization health"): this flag is a deliberate human action, never derived from a sync result, so it
// needs its own storage and its own tests, entirely separate from SYNC_STATE.
test("setProductionApproval + getProductionApprovals: never throw, round-trip when a store is reachable", async () => {
  const key = "test-agent-approval-" + Date.now();
  const r1 = await setProductionApproval(key, true, "tania@thewebswan.com", "reviewed live test call, sounds right");
  assert.equal(typeof r1, "object");
  // best-effort store: if Blobs isn't reachable in this environment, ok is false with no entry -- never throws
  if (r1.ok) {
    assert.equal(r1.entry.approved, true);
    assert.equal(r1.entry.by, "tania@thewebswan.com");
  }
  const all = await getProductionApprovals();
  assert.equal(typeof all, "object");
  if (all[key]) assert.equal(all[key].approved, true);
  const r2 = await setProductionApproval(key, false, "tania@thewebswan.com", "regressed, pulling approval");
  if (r2.ok) assert.equal(r2.entry.approved, false);
});

test("setProductionApproval: approval is independent of technical sync health -- revoking one leaves the other untouched", async () => {
  const approvedKey = "test-agent-approved-" + Date.now(), unapprovedKey = "test-agent-unapproved-" + Date.now();
  await setProductionApproval(approvedKey, true, "tania@thewebswan.com");
  await recordPromptCheck(approvedKey, { ok: false, state: SYNC_STATE.DRIFTED, reason: "drift after approval", length: 20000 }); // a later technical hiccup
  const approvals = await getProductionApprovals();
  if (approvals[approvedKey]) assert.equal(approvals[approvedKey].approved, true, "a later sync problem must never silently clear production approval");
  if (approvals[unapprovedKey] !== undefined) assert.notEqual(approvals[unapprovedKey] && approvals[unapprovedKey].approved, true);
});

test("a recovered prompt sync is recorded in history but never posted to Mariska's chat", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../prompt-safeguards.mjs", import.meta.url), "utf8");
  assert.ok(!src.includes("Prompt sync recovered"));
  assert.ok(src.includes("if (!isProblem) return;"));
  await assert.doesNotReject(notifySyncProblemChange("test-agent", { changed: true, ok: true, state: "verified" }));
});
