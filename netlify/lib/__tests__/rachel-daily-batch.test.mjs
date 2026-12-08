import test from "node:test";
import assert from "node:assert/strict";

// Tania, Dec 6 2026, her exact words: "rachel will notify when she is done with all calls" -- superseding the
// Dec 6 per-day-batch correction from earlier the same day (file kept its original name/location on purpose,
// matching jonathan-orange.test.mjs's existing precedent for this test directory). This covers the corrected
// behavior: one Mariska message once her WHOLE assigned batch clears (not per run, not per day), no duplicate
// across runs, and any item still "scheduled" anywhere in the list -- regardless of what day it's due -- holds
// the report back.
test("rachelAllDoneReport: one message for the whole assigned batch, not per run or per day; no duplicates; waits for everything", async (t) => {
  const mariskaMessages = [];
  // rachel-followups.mjs pulls in rachel-pipeline.mjs and lead-memory.mjs at module load, which both import
  // other team.mjs exports too -- none of this test's code paths touch them, but the mock replaces the whole
  // module, so every name any loaded file imports from it needs a (never-called) stand-in here.
  t.mock.module("../team.mjs", { namedExports: {
    addMessages: async (agentKey, msgs) => { if (agentKey === "mariska") mariskaMessages.push(...msgs); },
    askAI: async () => ({ text: "" }),
    brainFor: () => "claude",
    getSettings: async () => ({}),
    readSite: async () => "", researchWeb: async () => "",
    AGENTS: {},
  } });
  const { rachelAllDoneReport } = await import("../../functions/rachel-followups.mjs");

  // Fake Blobs store: just get/set, exactly what rachelAllDoneReport asks of it.
  const flags = new Map();
  const store = {
    get: async (k) => flags.get(k),
    set: async (k, v) => { flags.set(k, v); },
  };

  // Simulate a 10-lead assigned batch spanning more than one day, 2 processed per run -- 5 runs before it's
  // actually complete. callAt deliberately spans two different calendar days to prove the whole-batch (not
  // per-day) grouping: a batch that takes 3-5 days must still wait for every item, exactly as Tania asked.
  const dayA = new Date(Date.now() - 24 * 3600e3).toISOString();
  const dayB = new Date().toISOString();
  const makeLead = (i, status) => ({ id: "rf_" + i, name: "Lead " + i, business: "Biz " + i, phone: "415555000" + i, callAt: i < 5 ? dayA : dayB, status, reportedAt: status === "called" ? new Date().toISOString() : undefined, outcome: status === "called" ? "💬 Talked, no appointment yet" : undefined });
  const list = [];
  for (let i = 0; i < 10; i++) list.push(makeLead(i, "scheduled"));

  // Runs 1-4: two leads "called" each time, some still "scheduled" -- batch not complete, no Mariska message yet.
  for (let run = 0; run < 4; run++) {
    list[run * 2].status = "called"; list[run * 2].reportedAt = new Date().toISOString(); list[run * 2].outcome = "💬 Talked, no appointment yet";
    list[run * 2 + 1].status = "called"; list[run * 2 + 1].reportedAt = new Date().toISOString(); list[run * 2 + 1].outcome = "📵 No one picked up (no answer)";
    await rachelAllDoneReport(store, list);
    assert.equal(mariskaMessages.length, 0, "must not fire while any assigned lead is still scheduled (run " + run + ")");
  }

  // Run 5: the last two clear -- NOW the whole batch is complete, exactly one consolidated message fires.
  list[8].status = "called"; list[8].reportedAt = new Date().toISOString(); list[8].outcome = "📅 Booked 2:00 PM PT";
  list[9].status = "called"; list[9].reportedAt = new Date().toISOString(); list[9].outcome = "💬 Talked, no appointment yet";
  await rachelAllDoneReport(store, list);
  assert.equal(mariskaMessages.length, 1, "exactly one consolidated message once the whole assigned batch clears");
  assert.ok(/10 total/.test(mariskaMessages[0].text), "the message states the real batch size");
  assert.ok(/Lead 8/.test(mariskaMessages[0].text) && /Lead 0/.test(mariskaMessages[0].text), "every lead in the batch is named, not just the last run's, across both days it spanned");

  // A later run must never duplicate while nothing new has landed.
  await rachelAllDoneReport(store, list);
  assert.equal(mariskaMessages.length, 1, "no duplicate on a later run");

  // A rescheduled/newly-added appointment landing back in "scheduled" reopens the batch (same pattern as
  // Sebastien's, Eva's and Jonathan's whole-queue-done reports) -- no new message yet while it's still pending...
  list.push({ id: "rf_10", name: "Late add", business: "Biz 10", phone: "4155550010", callAt: new Date().toISOString(), status: "scheduled" });
  await rachelAllDoneReport(store, list);
  assert.equal(mariskaMessages.length, 1, "still no new message while the late addition is still pending");

  // ...but once that late addition is also handled, a genuine follow-up report fires -- it isn't silently lost.
  list[10].status = "called"; list[10].reportedAt = new Date().toISOString(); list[10].outcome = "💬 Talked, no appointment yet";
  await rachelAllDoneReport(store, list);
  assert.equal(mariskaMessages.length, 2, "a follow-up report fires once the late addition clears too");
  assert.ok(/Late add/.test(mariskaMessages[1].text), "the follow-up report covers the late addition");
});
