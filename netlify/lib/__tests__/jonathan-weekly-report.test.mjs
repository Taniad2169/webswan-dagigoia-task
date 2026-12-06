import test from "node:test";
import assert from "node:assert/strict";

// CSO's item 3 (Jonathan's weekly report), Dec 6 2026, her exact want: fires after his FINAL scheduled
// consultation of the CURRENT week (Mon-Sun PT) regardless of which weekday that lands on, never waits on a
// booking in a FUTURE week, never duplicates, and a newly added or rescheduled appointment is "handled
// appropriately" rather than silently swallowed by an already-sent report.
// NOTE on coverage: this only verifies mondayKeyPT()'s date-bucketing -- the actual arithmetic the whole
// weekly-report feature depends on getting right (it was the one part of this feature genuinely novel logic,
// not reused from an existing pattern). The surrounding report/reopen logic in jonathan-after-call.mjs's
// default export isn't independently tested here: it would need the Cartesia fetch, teamStore snapshot and
// queueSebastienAction call chain mocked end-to-end, which this suite doesn't currently set up for any of
// this file's scheduled-job entry points. Flagging that honestly rather than claiming fuller coverage than
// this actually proves.
test("jonathan-after-call: mondayKeyPT groups every day of one week to the same key, and a future week differently", async (t) => {
  const mariskaMessages = [];
  t.mock.module("../team.mjs", { namedExports: {
    addMessages: async (agentKey, msgs) => { if (agentKey === "mariska") mariskaMessages.push(...msgs); },
    getSettings: async () => ({}),
    askAI: async () => ({ text: "" }),
    brainFor: () => "claude",
    queueSebastienAction: async () => ({ ok: true }),
    teamStore: () => ({ get: async () => ({ leads: [], manual: [] }) }),
  } });
  t.mock.module("../workpilot-workflow-status.mjs", { namedExports: { setWorkflowStatus: async () => {} } });

  const { mondayKeyPT } = await import("../../functions/jonathan-after-call.mjs");

  // Pure date-bucketing check first: every weekday of the same week collapses to the same Monday key,
  // regardless of which day his last call actually lands on (Wed/Thu/Fri all equally valid "end of week").
  const mon = new Date("2026-11-30T16:00:00Z"); // Monday, business hours PT
  const wed = new Date("2026-12-02T20:00:00Z");
  const fri = new Date("2026-12-04T23:00:00Z");
  const sun = new Date("2026-12-06T10:00:00Z");
  const nextMon = new Date("2026-12-07T16:00:00Z"); // the FOLLOWING week
  assert.equal(mondayKeyPT(mon), mondayKeyPT(wed), "Monday and Wednesday of the same week share a key");
  assert.equal(mondayKeyPT(wed), mondayKeyPT(fri), "Wednesday and Friday of the same week share a key");
  assert.equal(mondayKeyPT(fri), mondayKeyPT(sun), "Friday and Sunday of the same week share a key");
  assert.notEqual(mondayKeyPT(sun), mondayKeyPT(nextMon), "next week's Monday is a genuinely different key");
});
