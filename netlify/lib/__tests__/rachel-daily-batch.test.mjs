import test from "node:test";
import assert from "node:assert/strict";

// CSO's item 3 correction, Dec 6 2026, her exact distinction: a dispatcher RUN (every 15 min, up to 4 calls)
// is not the same thing as Rachel's ASSIGNED CALLING BATCH (everything due a given calling day). This covers
// the corrected behavior: one Mariska message per PT calendar day, not one per run, no duplicate across runs,
// and a day that still has a pending item (including one rescheduled into the same day) does not fire yet.
test("rachelDailyBatchReport: one message per day, not per run; no duplicates; waits for the whole day's batch", async (t) => {
  const mariskaMessages = [];
  // rachel-followups.mjs pulls in rachel-pipeline.mjs and lead-memory.mjs at module load, which both import
  // other team.mjs exports too -- none of this test's code paths touch them, but the mock replaces the whole
  // module, so every name any loaded file imports from it needs a (never-called) stand-in here.
  t.mock.module("../team.mjs", { namedExports: {
    addMessages: async (agentKey, msgs) => { if (agentKey === "mariska") mariskaMessages.push(...msgs); },
    askAI: async () => ({ text: "" }),
    brainFor: () => "claude",
    getSettings: async () => ({}),
    readSite: async () => "",
    AGENTS: {},
  } });
  const { dayKeyPT, rachelDailyBatchReport } = await import("../../functions/rachel-followups.mjs");

  const today = dayKeyPT(new Date());
  // Fake Blobs store: just get/set, exactly what rachelDailyBatchReport asks of it.
  const flags = new Map();
  const store = {
    get: async (k) => flags.get(k),
    set: async (k, v) => { flags.set(k, v); },
  };

  // Simulate a 10-lead day, 2 processed per run -- 5 runs total before the batch is actually complete.
  const makeLead = (i, status) => ({ id: "rf_" + i, name: "Lead " + i, business: "Biz " + i, phone: "415555000" + i, callAt: new Date().toISOString(), status, reportedAt: status === "called" ? new Date().toISOString() : undefined, outcome: status === "called" ? "💬 Talked, no appointment yet" : undefined });
  const list = [];
  for (let i = 0; i < 10; i++) list.push(makeLead(i, "scheduled"));

  // Runs 1-4: two leads "called" each time, 2 still "scheduled" -- batch not complete, no Mariska message yet.
  for (let run = 0; run < 4; run++) {
    list[run * 2].status = "called"; list[run * 2].reportedAt = new Date().toISOString(); list[run * 2].outcome = "💬 Talked, no appointment yet";
    list[run * 2 + 1].status = "called"; list[run * 2 + 1].reportedAt = new Date().toISOString(); list[run * 2 + 1].outcome = "📵 No one picked up (no answer)";
    await rachelDailyBatchReport(store, list);
    assert.equal(mariskaMessages.length, 0, "must not fire while any of today's leads are still scheduled (run " + run + ")");
  }

  // Run 5: the last two clear -- NOW the batch is complete, exactly one consolidated message fires.
  list[8].status = "called"; list[8].reportedAt = new Date().toISOString(); list[8].outcome = "📅 Booked 2:00 PM PT";
  list[9].status = "called"; list[9].reportedAt = new Date().toISOString(); list[9].outcome = "💬 Talked, no appointment yet";
  await rachelDailyBatchReport(store, list);
  assert.equal(mariskaMessages.length, 1, "exactly one consolidated message once the whole day's batch clears");
  assert.ok(/10 calls/.test(mariskaMessages[0].text), "the message states the real batch size");
  assert.ok(/Lead 8/.test(mariskaMessages[0].text) && /Lead 0/.test(mariskaMessages[0].text), "every lead in the batch is named, not just the last run's");

  // A later run the same day must never duplicate while nothing new has landed.
  await rachelDailyBatchReport(store, list);
  assert.equal(mariskaMessages.length, 1, "no duplicate on a later run the same day");

  // A rescheduled/newly-added appointment landing back in "scheduled" for today reopens that day (same
  // pattern as Jonathan's weekly report) -- no new message yet while it's still pending...
  list.push({ id: "rf_10", name: "Late add", business: "Biz 10", phone: "4155550010", callAt: new Date().toISOString(), status: "scheduled" });
  await rachelDailyBatchReport(store, list);
  assert.equal(mariskaMessages.length, 1, "still no new message while the late addition is still pending");

  // ...but once that late addition is also handled, a genuine follow-up report fires -- it isn't silently lost.
  list[10].status = "called"; list[10].reportedAt = new Date().toISOString(); list[10].outcome = "💬 Talked, no appointment yet";
  await rachelDailyBatchReport(store, list);
  assert.equal(mariskaMessages.length, 2, "a follow-up report fires once the late addition clears too");
  assert.ok(/Late add/.test(mariskaMessages[1].text), "the follow-up report covers the late addition");
});
