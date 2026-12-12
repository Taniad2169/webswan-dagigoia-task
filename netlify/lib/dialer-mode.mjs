// Tania, Dec 5 2026: "implement the 3 operating modes we approved: off, on demand, and scheduled." The
// underlying permission cascade in dialer-plan.mjs (DIALER_OFF, the weekend/holiday blackout, per-agent manual
// silence, training-focus pauses, the dated and standing campaign plans, Rebecca's on-demand rule) is already
// correct and already live-tested in production -- this module does not change any of that logic or any actual
// dialing behavior. What it adds is a clear, explicit, single mode label + plain-English reason per agent, so
// nobody (Tania, Mariska's future report, a status page) has to mentally re-run the whole cascade to know why
// an agent can or can't call right now. Read-only, no network calls, no writes.
import { dialerOff, seasonalOff, SEASONAL_OFF, dialerBlackoutActive, agentSilencedToday, TRAINING_FOCUS, planActive, standingPlanDayActive, STANDING_PLAN_DAYS, callerAllowed } from "./dialer-plan.mjs";

// Same event-triggered exemptions dialer-plan.mjs's own callerAllowed() uses -- not a campaign window, not a
// CEO on-demand trigger, but fired by a specific prior event (a booked compliance review, a next-day follow-up).
const PLAN_EXEMPT = ["jonathan"]; // "rachelout" left this list Dec 7 2026 (now DIALER_OFF)

function trainingFocusActiveNow() {
  const d = new Date().toLocaleDateString("en-CA", { timeZone: TRAINING_FOCUS.tz });
  return d >= TRAINING_FOCUS.start && d <= TRAINING_FOCUS.end;
}

// One agent's current mode: "off" | "on-demand" | "scheduled" | "event-triggered".
export function dialerModeFor(agent, silencedAgents) {
  const base = String(agent || "").toLowerCase().split("_")[0];
  const allowedRightNow = callerAllowed(agent, silencedAgents);

  if (dialerOff(base)) return { agent: base, mode: "off", reason: "permanently off (DIALER_OFF)", allowedRightNow: false };
  if (seasonalOff(base)) return { agent: base, mode: "off", reason: "on seasonal leave until " + SEASONAL_OFF.until[base] + " -- back on the dialer the next day, nothing to switch back on", allowedRightNow: false };
  if (dialerBlackoutActive()) return { agent: base, mode: "off", reason: "whole-dialer blackout is currently active", allowedRightNow: false };
  if (agentSilencedToday(base, silencedAgents)) return { agent: base, mode: "off", reason: "manually silenced today (Voice Studio per-agent switch)", allowedRightNow: false };
  if (trainingFocusActiveNow() && TRAINING_FOCUS.paused.includes(base)) return { agent: base, mode: "off", reason: "paused for training focus", allowedRightNow: false };

  if (base === "rebecca" || base === "rebeccain") {
    return { agent: base, mode: "on-demand", reason: "Rebecca's on-demand line -- the CEO picks the lead and triggers the call, Mon-Sat, never auto-dialed by a campaign", allowedRightNow };
  }

  if (PLAN_EXEMPT.includes(base)) {
    return { agent: base, mode: "event-triggered", reason: "responds to a specific prior event (a booked compliance review, a next-day follow-up), not a campaign window or a CEO on-demand trigger", allowedRightNow: true };
  }

  if (base === "jenna" || base === "george") {
    const scheduledToday = planActive() || standingPlanDayActive();
    return {
      agent: base,
      mode: scheduledToday ? "scheduled" : "off",
      reason: scheduledToday ? "on today's automatic campaign-dialer window" : `not a campaign day (standing days are ${[...STANDING_PLAN_DAYS].join("/")})`,
      allowedRightNow,
    };
  }

  return {
    agent: base,
    mode: allowedRightNow ? "on-demand" : "off",
    reason: allowedRightNow ? "not gated by any campaign window -- allowed whenever triggered" : "blocked by an active restriction",
    allowedRightNow,
  };
}

export function dialerModeReport(agents, silencedAgents) {
  return agents.map((a) => dialerModeFor(a, silencedAgents));
}
