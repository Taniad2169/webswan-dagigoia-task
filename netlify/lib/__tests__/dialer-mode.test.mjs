import test from "node:test";
import assert from "node:assert/strict";
import { dialerModeFor } from "../dialer-mode.mjs";
import { planActive, standingPlanDayActive } from "../dialer-plan.mjs";

test("dialerModeFor: Alek, Monica and Sebastien are always off, regardless of silencedAgents", () => {
  for (const a of ["alek", "monica", "sebastien"]) {
    const r = dialerModeFor(a, {});
    assert.equal(r.mode, "off");
    assert.equal(r.allowedRightNow, false);
  }
});

test("dialerModeFor: Mariska (rebecca / rebeccain) is always on-demand, never scheduled", () => {
  assert.equal(dialerModeFor("rebecca", {}).mode, "on-demand");
  assert.equal(dialerModeFor("rebeccain", {}).mode, "on-demand");
});

test("dialerModeFor: Jonathan and Rachel's follow-up line are event-triggered and always allowed", () => {
  const j = dialerModeFor("jonathan", {});
  assert.equal(j.mode, "event-triggered");
  assert.equal(j.allowedRightNow, true);
  const r = dialerModeFor("rachelout", {});
  assert.equal(r.mode, "event-triggered");
  assert.equal(r.allowedRightNow, true);
});

test("dialerModeFor: Jenna/George's mode matches the real underlying campaign-plan state right now", () => {
  const scheduledToday = planActive() || standingPlanDayActive();
  assert.equal(dialerModeFor("jenna", {}).mode, scheduledToday ? "scheduled" : "off");
  assert.equal(dialerModeFor("george", {}).mode, scheduledToday ? "scheduled" : "off");
});

test("dialerModeFor: a manual per-agent silence always forces off, even for someone normally scheduled/on-demand", () => {
  const future = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  assert.equal(dialerModeFor("jenna", { jenna: future }).mode, "off");
  assert.equal(dialerModeFor("rebecca", { rebecca: future }).mode, "off");
});

test("dialerModeFor: a language-suffixed key (george_es) resolves to its base agent's mode", () => {
  assert.equal(dialerModeFor("george_es", {}).mode, dialerModeFor("george", {}).mode);
});
