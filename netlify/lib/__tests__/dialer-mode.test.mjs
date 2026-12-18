import test from "node:test";
import assert from "node:assert/strict";
import { dialerModeFor } from "../dialer-mode.mjs";
import { planActive, standingPlanDayActive, seasonalOff } from "../dialer-plan.mjs";

test("dialerModeFor: Alek, Monica, Sebastien, George (retired Dec 7 2026) and rachelout are always off, regardless of silencedAgents", () => {
  for (const a of ["alek", "monica", "sebastien", "george", "rachelout"]) {
    const r = dialerModeFor(a, {});
    assert.equal(r.mode, "off");
    assert.equal(r.allowedRightNow, false);
  }
});

test("dialerModeFor: Mariska (rebecca / rebeccain) is always on-demand, never scheduled", () => {
  assert.equal(dialerModeFor("rebecca", {}).mode, "on-demand");
  assert.equal(dialerModeFor("rebeccain", {}).mode, "on-demand");
});

test("dialerModeFor: Jonathan is event-triggered and always allowed; Rachel's outbound line (rachelout) is permanently off since Dec 7 2026", () => {
  const j = dialerModeFor("jonathan", {});
  assert.equal(j.mode, "event-triggered");
  assert.equal(j.allowedRightNow, true);
  const r = dialerModeFor("rachelout", {});
  assert.equal(r.mode, "off");
  assert.equal(r.allowedRightNow, false);
});

test("dialerModeFor: Rachel's INBOUND key (rachel) is never turned off by rachelout being on DIALER_OFF", () => {
  assert.notEqual(dialerModeFor("rachel", {}).reason, "permanently off (DIALER_OFF)");
  assert.notEqual(dialerModeFor("jennifer", {}).reason, "permanently off (DIALER_OFF)");
});

test("dialerModeFor: Jenna's mode matches the real underlying campaign-plan state right now (George is retired -> always off)", () => {
  const scheduledToday = planActive() || standingPlanDayActive();
  // Dec 2026: Jenna is on a dated leave (SEASONAL_OFF) -- while it is active she is "off" whatever the plan says; the leave wins by design.
  assert.equal(dialerModeFor("jenna", {}).mode, !seasonalOff("jenna") && scheduledToday ? "scheduled" : "off");
  assert.equal(dialerModeFor("george", {}).mode, "off");
});

test("dialerModeFor: a manual per-agent silence always forces off, even for someone normally scheduled/on-demand", () => {
  const future = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  assert.equal(dialerModeFor("jenna", { jenna: future }).mode, "off");
  assert.equal(dialerModeFor("rebecca", { rebecca: future }).mode, "off");
});

test("dialerModeFor: a language-suffixed key (george_es) resolves to its base agent's mode", () => {
  assert.equal(dialerModeFor("george_es", {}).mode, dialerModeFor("george", {}).mode);
  assert.equal(dialerModeFor("george_es", {}).mode, "off");
});
