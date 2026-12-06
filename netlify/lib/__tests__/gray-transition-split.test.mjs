// Dec 6 2026, CSO/Gips caught a real bug in the Dec 6 gray-transition fix this file used to test: gray was
// firing off `evaEmailContent` landing on the Firestore lead doc -- but that field is just Sebastien's own
// authored copy of the content (team.mjs item 49), written through workpilot-agent-fields.mjs, completely
// separate from whether Eva's queue ever ran or Gmail ever accepted the draft. A lead could show gray with
// no draft in Gmail at all. The real draft-readiness signal was moved to where the real Gmail call happens --
// team-jobs.mjs's evaQueue(), gated on scriptCallBiz's own r.ok -- see eva-queue-draft-trigger.test.mjs.
//
// This file now only covers what's left in checkAndNotifyHandoff(): the 4-deliverable departmental-readiness
// notification, which never touched color even before this correction and is unaffected by it.
import test from "node:test";
import assert from "node:assert/strict";

test("checkAndNotifyHandoff: departmental readiness only -- never touches color, idempotent, missing fields reported", async (t) => {
  const docs = new Map(Object.entries({
    "leads/lead-1": { companyName: "Partial Co", evaEmailContent: "draft text" }, // missing 3 of 4
    "leads/lead-2": {
      companyName: "Full Co",
      sebastienProspectIntelligence: "x", evaEmailContent: "x", rachelFollowupScript: "x", jonathanComplianceBriefing: "x",
    },
    "leads/lead-3": {
      companyName: "Already Notified Co",
      sebastienProspectIntelligence: "x", evaEmailContent: "x", rachelFollowupScript: "x", jonathanComplianceBriefing: "x",
      handoffNotified: "true",
    },
  }));
  const patches = [];
  const mariskaMessages = [];
  t.mock.module("../workpilot-firestore.mjs", { namedExports: {
    getDoc: async (path) => { const d = docs.get(path); return d ? { fields: { ...d } } : null; },
    patchDocFields: async (path, patch) => { patches.push({ path, patch }); docs.set(path, { ...(docs.get(path) || {}), ...patch }); return true; },
  } });
  t.mock.module("../team.mjs", { namedExports: {
    addMessages: async (agentKey, msgs) => { if (agentKey === "mariska") mariskaMessages.push(...msgs); },
  } });
  const { checkAndNotifyHandoff, REQUIRED_FOR_HANDOFF } = await import("../workpilot-handoffs.mjs");

  // 1. Missing 3 of 4 -- not ready, nothing notified, no patch.
  const r1 = await checkAndNotifyHandoff("lead-1");
  assert.equal(r1.ready, false);
  assert.equal(r1.notified, false);
  assert.deepEqual(r1.missing.sort(), REQUIRED_FOR_HANDOFF.filter((f) => f !== "evaEmailContent").sort());
  assert.equal(r1.grayNotified, undefined, "the removed field must not reappear on the result");

  // 2. All 4 present, not yet notified -- fires once.
  const r2 = await checkAndNotifyHandoff("lead-2");
  assert.equal(r2.ready, true);
  assert.equal(r2.notified, true);
  assert.ok(mariskaMessages.some((m) => /cleared to act/i.test(m.text)));
  assert.ok(patches.some((p) => p.path === "leads/lead-2" && p.patch.handoffNotified === "true"));

  // 3. Already notified -- idempotent, no duplicate message.
  const before = mariskaMessages.length;
  const r3 = await checkAndNotifyHandoff("lead-3");
  assert.equal(r3.ready, true);
  assert.equal(r3.notified, false, "already-notified leads must not re-fire");
  assert.equal(mariskaMessages.length, before, "no duplicate Mariska message");
});
