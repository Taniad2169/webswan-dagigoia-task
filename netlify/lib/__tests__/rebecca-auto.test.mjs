import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { autoDialKey, autoKeyMatches, autoDialDue, pickAutoDial, isWaitError } from "../rebecca-auto.mjs";
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const lead = (o = {}) => Object.assign({ id: "rf_1", status: "scheduled", approved: true, preparedAt: "2026-12-08T20:00:00Z", script: "REBECCA'S SCRIPT ...", kind: "compliance", state: "NY", callAt: "2026-12-09T16:00:00Z" }, o);

test("server-side key: derived from a server secret, constant for the same secret, wrong key refused, no secret means no key", () => {
  const env = { CARTESIA_API_KEY: "sk_test_123" };
  assert.equal(autoDialKey(env).length, 64);
  assert.ok(autoKeyMatches(autoDialKey(env), env));
  assert.ok(!autoKeyMatches("x".repeat(64), env) && !autoKeyMatches("", env) && !autoKeyMatches(undefined, env));
  assert.equal(autoDialKey({}), ""); assert.ok(!autoKeyMatches("", {}));
});

test("auto-dial is due only for approved, prepared follow-ups, Mon-Thu, 8 AM-3 PM Pacific, West Coast not before 10", () => {
  const wed8 = new Date("2026-12-09T16:00:00Z"), wed7 = new Date("2026-12-09T15:00:00Z"), wed10 = new Date("2026-12-09T18:00:00Z");
  assert.ok(autoDialDue(lead(), wed8));
  assert.ok(!autoDialDue(lead(), new Date("2026-12-09T15:59:00Z")), "before callAt");
  assert.ok(!autoDialDue(lead({ approved: false }), wed8) && !autoDialDue(lead({ approved: undefined }), wed8));
  assert.ok(!autoDialDue(lead({ preparedAt: "" }), wed8) && !autoDialDue(lead({ script: "" }), wed8), "no Sebastien script yet");
  assert.ok(autoDialDue(lead({ kind: "advertising" }), wed8), "advertising follow-ups auto-dial too (Tania, Dec 8 2026)");
  assert.ok(!autoDialDue(lead({ status: "called" }), wed8) && !autoDialDue(lead({ status: "cancelled" }), wed8));
  assert.ok(!autoDialDue(lead({ autoTries: 3 }), wed8));
  assert.ok(!autoDialDue(lead({ state: "CA", callAt: "2026-12-09T15:00:00Z" }), wed7), "West Coast never before 10 AM PT");
  assert.ok(autoDialDue(lead({ state: "CA", callAt: "2026-12-09T15:00:00Z" }), wed10));
  assert.ok(!autoDialDue(lead(), new Date("2026-12-11T17:00:00Z")), "Friday");
  assert.ok(!autoDialDue(lead(), new Date("2026-12-12T17:00:00Z")), "Saturday");
  assert.ok(!autoDialDue(lead(), new Date("2026-12-09T23:30:00Z")), "after 3 PM Pacific");
});

test("pickAutoDial: oldest first, capped per run; wait errors do not use up a try", () => {
  const now = new Date("2026-12-09T17:00:00Z");
  const l = [1, 2, 3, 4, 5].map((i) => lead({ id: "rf_" + i, callAt: "2026-12-09T16:0" + (6 - i) + ":00Z" }));
  const p = pickAutoDial(l, now); assert.equal(p.length, 3); assert.equal(p[0].id, "rf_5");
  assert.ok(isWaitError("It's outside their business hours (8 AM-5 PM weekdays, their time) -- try again then."));
  assert.ok(!isWaitError("This number is on the Do Not Call list."));
});

test("wiring: the hourly job starts calls through followup_call_rebecca with the server key and honors the dialer pause; voice-calls accepts the key for that one action only", () => {
  const f = read("../../functions/rachel-followups.mjs");
  assert.ok(f.includes("autoDialRebecca(store)") && f.includes("q.paused") && f.includes('"x-rebecca-auto": key') && f.includes('action: "followup_call_rebecca"'));
  assert.ok(f.indexOf('await store.setJSON("rachel-followups", list);') < f.indexOf("await autoDialRebecca(store)"), "auto-dial runs after the existing write");
  assert.ok(/schedule: "0 13-22 \* \* 1-5"/.test(f), "cron unchanged: no new invocations");
  const v = read("../../functions/voice-calls.mjs");
  assert.ok(v.includes('autoKeyMatches(req.headers.get("x-rebecca-auto"))') && v.includes('viaAuto && b.action !== "followup_call_rebecca"'));
});

test("Jonathan researches the lead's state and writes JONATHAN'S SCRIPT when an appointment is booked; Rebecca marks Tania's bookings orange", async () => {
  const { JONATHAN_SOURCES } = await import("../jonathan-sources.mjs");
  for (const t of ["ATTORNEY GENERAL", "ada.gov", "hhs.gov/hipaa", "Seyfarth", "UsableNet", "ONLY if a source you actually read says so"]) assert.ok(JONATHAN_SOURCES.includes(t), t);
  const vt = read("../../functions/voice-tools.mjs");
  assert.ok(vt.includes('startJobs(["jonathan_prep:" + cbId])') && vt.includes('setWorkflowStatus(leadId2, "orange"') && vt.includes('tag: "hot"'));
  assert.ok(read("../rachel-pipeline.mjs").includes("export async function prepJonathanBrief") && read("../team-jobs.mjs").includes("jonathan_prep: (a) => prepJonathanBrief(a)"));
  assert.ok(read("../../functions/team-jobs-background.mjs").includes('name === "jonathan_prep"'));
  assert.ok(read("../../functions/alek-callbacks.mjs").includes("/^JONATHAN'S SCRIPT/.test(findings)"));
});

test("Jonathan's brief mixes Sebastien's profiling method, the prospect's website findings, and the state penalty + lawsuit research", async () => {
  const { JONATHAN_PROFILING } = await import("../jonathan-sources.mjs");
  for (const t of ["communication style", "what motivates them", "what to avoid", "2 sharpest findings", "never invent"]) assert.ok(JONATHAN_PROFILING.includes(t), t);
  const rp = read("../rachel-pipeline.mjs");
  const i = rp.indexOf("export async function prepJonathanBrief"), body = rp.slice(i, i + 6500);
  for (const t of ["sebastienScreen(c0", "quickScan(c0.website)", "readSite(c0.website)", "FINDINGS: name EXACTLY 2", "STATE BRIEF:", "PROFILE:", "JONATHAN_PROFILING", "REBUTTALS:"]) assert.ok(body.includes(t), t);
});
