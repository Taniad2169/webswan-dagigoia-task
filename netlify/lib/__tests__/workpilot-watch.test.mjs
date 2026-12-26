import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STAGE_LIMITS_HOURS, hoursInStage, findStuckLeads, findSyncProblems, dedupe, formatReport, runWorkflowWatch, SYNC_STALE_HOURS,
} from "../workpilot-watch.mjs";

const NOW = Date.parse("2026-12-24T20:00:00Z");
const ago = (h) => new Date(NOW - h * 3600e3).toISOString();
const lead = (id, status, hoursAgo, extra = {}) => ({ id, name: "Biz " + id, workflowStatus: status,
  workflowStatusHistory: JSON.stringify([{ at: ago(hoursAgo), from: "new", to: status }]), updateTime: ago(1), ...extra });

test("hours in stage come from the newest history entry INTO the current stage, else the last update", () => {
  assert.equal(Math.round(hoursInStage(lead("a", "lavender", 30), NOW)), 30);
  assert.equal(Math.round(hoursInStage({ id: "b", workflowStatus: "lavender", updateTime: ago(5) }, NOW)), 5);
  assert.equal(hoursInStage({ id: "c", workflowStatus: "lavender", workflowStatusHistory: "not json" }, NOW), null);
});

test("a lead is flagged only after its stage limit, urgent after the urgent limit", () => {
  const L = STAGE_LIMITS_HOURS;
  const leads = [
    lead("fresh", "lavender", L.lavender.limit - 1),
    lead("stuck", "lavender", L.lavender.limit + 1),
    lead("bad", "lavender", L.lavender.urgent + 1),
    lead("hot", "orange", L.orange.limit + 2),
  ];
  const f = findStuckLeads(leads, NOW);
  assert.deepEqual(f.map((x) => x.leadId).sort(), ["bad", "hot", "stuck"]);
  assert.equal(f.find((x) => x.leadId === "stuck").severity, "watch");
  assert.equal(f.find((x) => x.leadId === "bad").severity, "urgent");
  assert.equal(f[0].severity, "urgent", "urgent first");
});

test("the end of the line is never flagged (charcoal-gray, new, empty); grey-check is Rebecca's stage now (Dec 25 2026)", () => {
  const f = findStuckLeads([lead("d", "gray-check", 500), lead("e", "charcoal-gray", 500), lead("g", "new", 500), lead("h", "", 500)], NOW);
  assert.deepEqual(f.map((x) => x.leadId), ["d"]);
  assert.equal(f[0].owner, "Rebecca");
});

test("Rebecca's follow-ups: gave up after 3 tries, waiting on Tania's review or OK, and nothing for a healthy one", async () => {
  const { findFollowupProblems } = await import("../workpilot-watch.mjs");
  const f = findFollowupProblems([
    { id: "1", status: "scheduled", business: "A Dental", autoTries: 3, autoNote: "auto-dial: Already called by jenna" },
    { id: "2", status: "scheduled", business: "B Law", autoTries: 1, autoNote: "auto-dial: NEEDS REVIEW: industry missing" },
    { id: "3", status: "scheduled", business: "C Chiro", approved: false },
    { id: "4", status: "scheduled", business: "D Fine", approved: true, autoTries: 0 },
    { id: "5", status: "called", business: "E Done", autoTries: 3 },
  ]);
  assert.deepEqual(f.map((x) => x.key), ["rebecca:1", "rebecca:2", "rebecca-ok:3"]);
  assert.equal(f[0].severity, "urgent");
});

test("quiet until Jan 9 2027 (Pacific): nothing is reported and nothing is remembered, then everything still stuck is reported", async () => {
  const { isQuiet } = await import("../workpilot-watch.mjs");
  assert.equal(isQuiet(Date.parse("2027-01-08T20:00:00Z")), true);
  assert.equal(isQuiet(Date.parse("2027-01-09T09:00:00Z")), false);
  const posts = [], state = { v: null };
  const deps = (now) => ({ now: () => now, fetchLeads: async () => [lead("x", "light-gray", 900)], getSyncStatus: async () => null,
    getState: async () => state.v, setState: async (v) => { state.v = v; }, post: async (a, m) => posts.push(a) });
  const q = await runWorkflowWatch(deps(Date.parse("2027-01-05T20:00:00Z")));
  assert.equal(q.quiet, true); assert.equal(posts.length, 0); assert.equal(state.v, null);
  const r = await runWorkflowWatch(deps(Date.parse("2027-01-09T18:00:00Z")));
  assert.equal(r.reported, 1); assert.ok(posts.includes("mariska"));
});

test("the stages match the real workflow vocabulary", async () => {
  const { WORKFLOW_STATUSES } = await import("../workpilot-workflow-status.mjs");
  for (const k of Object.keys(STAGE_LIMITS_HOURS)) assert.ok(WORKFLOW_STATUSES.includes(k), k + " is not a real workflow status");
});

test("sync problems: stale run, errors, and recent write failures", () => {
  assert.equal(findSyncProblems({ at: ago(0.2), ok: true, errors: 0 }, NOW).length, 0);
  assert.equal(findSyncProblems({ at: ago(SYNC_STALE_HOURS + 1), ok: true, errors: 0 }, NOW)[0].key, "sync:stale");
  const e = findSyncProblems({ at: ago(0.2), ok: false, errors: 2, error: "boom" }, NOW);
  assert.ok(e.some((x) => x.key === "sync:errors" && /boom/.test(x.text)));
  const w = findSyncProblems({ at: ago(0.2), ok: true, errors: 0, writeErrors: [{ at: ago(1), error: "403" }, { at: ago(9), error: "old" }] }, NOW);
  assert.ok(w.some((x) => x.key === "sync:writes" && /1 call/.test(x.text)));
  assert.deepEqual(findSyncProblems(null, NOW), []);
});

test("the same problem is reported once, re-reported after 24 hours, and forgotten once it is fixed", () => {
  const f = [{ key: "k1", kind: "sync", severity: "watch", text: "x" }];
  const a = dedupe(f, {}, NOW);
  assert.equal(a.toReport.length, 1);
  const b = dedupe(f, a.nextState, NOW + 3 * 3600e3);
  assert.equal(b.toReport.length, 0);
  const c = dedupe(f, a.nextState, NOW + 25 * 3600e3);
  assert.equal(c.toReport.length, 1);
  const d = dedupe([], a.nextState, NOW + 1);
  assert.deepEqual(d.nextState.seen, {});
});

test("the report names the lead, the stage, how long, and who owns it, and says nothing was changed", () => {
  const t = formatReport(findStuckLeads([lead("x", "orange", 30)], NOW));
  assert.match(t, /Biz x/); assert.match(t, /orange/); assert.match(t, /Tania/); assert.match(t, /did not change anything/);
});

test("runner: posts to ClaudieBoo, Mariska and Sentinel, writes state, and stays quiet the second time", async () => {
  const posts = []; let state = null;
  const deps = { now: () => NOW, quietUntil: "2000-01-01",
    fetchLeads: async () => [lead("s1", "lavender", 50)], getSyncStatus: async () => ({ at: ago(0.1), ok: true, errors: 0 }),
    getState: async () => state, setState: async (v) => { state = v; }, post: async (a, m) => { posts.push([a, m]); } };
  const r1 = await runWorkflowWatch(deps);
  assert.equal(r1.reported, 1);
  assert.deepEqual(posts.map((p) => p[0]), ["claude", "mariska", "sentinel"]);
  assert.equal(posts[0][1].role, "agent");
  assert.equal(posts[1][1].kind, "handoff"); assert.equal(posts[1][1].from, "claude");
  const r2 = await runWorkflowWatch(deps);
  assert.equal(r2.reported, 0); assert.equal(posts.length, 3, "no repeat");
});

test("runner: a healthy workflow posts nothing at all", async () => {
  const posts = [];
  const r = await runWorkflowWatch({ now: () => NOW, quietUntil: "2000-01-01", fetchLeads: async () => [lead("ok", "lavender", 2)], getSyncStatus: async () => ({ at: ago(0.1), ok: true, errors: 0 }),
    getState: async () => null, setState: async () => {}, post: async (a, m) => posts.push([a, m]) });
  assert.equal(r.reported, 0); assert.equal(posts.length, 0);
});

test("runner: if WorkPilot's database cannot be read, that itself is reported (not silently skipped)", async () => {
  const posts = [];
  const r = await runWorkflowWatch({ now: () => NOW, quietUntil: "2000-01-01", fetchLeads: async () => { throw new Error("WorkPilot database 403"); }, getSyncStatus: async () => null,
    getState: async () => null, setState: async () => {}, post: async (a, m) => posts.push([a, m]) });
  assert.equal(r.reported, 1); assert.match(posts[0][1].text, /could not read WorkPilot/);
});

test("safety: the watcher is read-only and adds no schedule", () => {
  const src = readFileSync(new URL("../workpilot-watch.mjs", import.meta.url), "utf8");
  assert.ok(!/patchDocFields|setWorkflowStatus|method:\s*"(PATCH|PUT|DELETE)"|sendMail|\.send\(|startJobs/.test(src), "must not write, send or start jobs");
  const sched = readFileSync(new URL("../../functions/team-schedule.mjs", import.meta.url), "utf8");
  assert.equal((sched.match(/export const config/g) || []).length, 1, "team-schedule keeps its single existing schedule");
  assert.ok(sched.includes('schedule: "*/30 13-23,0-4 * * *"'), "its 30-minute schedule is unchanged");
  assert.ok(!readFileSync(new URL("../workpilot-watch.mjs", import.meta.url), "utf8").includes("export const config"), "no new function config");
});

test("ClaudieBoo knows his watch role and its limits; phone agents do not carry it", async () => {
  const { AGENTS } = await import("../team.mjs");
  assert.match(AGENTS.claude.system, /WORKPILOT WATCH/);
  assert.match(AGENTS.claude.system, /you cannot fix code/);
  for (const k of ["rachel", "jenna", "monica", "rebecca"]) if (AGENTS[k]) assert.ok(!AGENTS[k].system.includes("WORKPILOT WATCH"));
});
