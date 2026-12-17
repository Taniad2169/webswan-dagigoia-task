import test from "node:test";
import assert from "node:assert/strict";

// Tania, Dec 17 2026, her exact words: "Rebecca run the calls she is done with all the calls for the day she
// notified mariska" -- supersedes the Dec 6 whole-queue-done version this file used to cover (file kept its
// original name/location on purpose). This covers the corrected behavior: one Mariska message once every one
// of TODAY's calls is done (not per-call, not whole-queue), never held back by a call booked for another day,
// no duplicate across runs, and a late addition for today reopens it.
test("rachelDailyDoneReport: one message once today's calls clear; never blocked by another day; no duplicates", async (t) => {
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
  const { rachelDailyDoneReport } = await import("../../functions/rachel-followups.mjs");

  // Fake Blobs store: just get/set, exactly what rachelDailyDoneReport asks of it.
  const flags = new Map();
  const store = {
    get: async (k) => flags.get(k),
    set: async (k, v) => { flags.set(k, v); },
  };

  const yesterday = new Date(Date.now() - 24 * 3600e3).toISOString();
  const today = new Date().toISOString();
  const makeLead = (i, status, callAt) => ({ id: "rf_" + i, name: "Lead " + i, business: "Biz " + i, phone: "415555000" + i, callAt, status, reportedAt: status === "called" ? new Date().toISOString() : undefined, outcome: status === "called" ? "💬 Talked, no appointment yet" : undefined });
  const list = [];
  // A lead from YESTERDAY, already fully called and reported -- must never hold up or appear in today's report.
  list.push(makeLead(-1, "called", yesterday));
  // 6 leads due TODAY.
  for (let i = 0; i < 6; i++) list.push(makeLead(i, "scheduled", today));

  // Runs 1-2: two leads called each time, some still scheduled for today -- no Mariska message yet.
  for (let run = 0; run < 2; run++) {
    list[1 + run * 2].status = "called"; list[1 + run * 2].reportedAt = new Date().toISOString(); list[1 + run * 2].outcome = "💬 Talked, no appointment yet";
    list[1 + run * 2 + 1].status = "called"; list[1 + run * 2 + 1].reportedAt = new Date().toISOString(); list[1 + run * 2 + 1].outcome = "📵 No one picked up (no answer)";
    await rachelDailyDoneReport(store, list);
    assert.equal(mariskaMessages.length, 0, "must not fire while any of today's leads is still scheduled (run " + run + ")");
  }

  // Run 3: the last two of today clear -- NOW today's whole set is done, exactly one message fires.
  list[5].status = "called"; list[5].reportedAt = new Date().toISOString(); list[5].outcome = "📅 Booked 2:00 PM PT";
  list[6].status = "called"; list[6].reportedAt = new Date().toISOString(); list[6].outcome = "💬 Talked, no appointment yet";
  await rachelDailyDoneReport(store, list);
  assert.equal(mariskaMessages.length, 1, "exactly one message once today's calls clear");
  assert.ok(/6 total/.test(mariskaMessages[0].text), "the message states today's real total (not yesterday's leftover)");
  assert.ok(/Lead 0/.test(mariskaMessages[0].text) && /Lead 5/.test(mariskaMessages[0].text), "every one of today's leads is named");
  assert.ok(!/Lead -1/.test(mariskaMessages[0].text), "yesterday's already-finished lead is never pulled into today's report");

  // A later run must never duplicate while nothing new has landed for today.
  await rachelDailyDoneReport(store, list);
  assert.equal(mariskaMessages.length, 1, "no duplicate on a later run");

  // A newly-added appointment for TODAY reopens today's report -- no new message yet while it's still pending...
  list.push({ id: "rf_late", name: "Late add", business: "Biz late", phone: "4155550099", callAt: new Date().toISOString(), status: "scheduled" });
  await rachelDailyDoneReport(store, list);
  assert.equal(mariskaMessages.length, 1, "still no new message while the late addition is still pending");

  // ...but once that late addition is also handled, a genuine follow-up report fires -- it isn't silently lost.
  list[7].status = "called"; list[7].reportedAt = new Date().toISOString(); list[7].outcome = "💬 Talked, no appointment yet";
  await rachelDailyDoneReport(store, list);
  assert.equal(mariskaMessages.length, 2, "a follow-up report fires once the late addition clears too");
  assert.ok(/Late add/.test(mariskaMessages[1].text), "the follow-up report covers the late addition");
});
