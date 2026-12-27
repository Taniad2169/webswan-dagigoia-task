// Tania, Dec 8 2026: Rebecca's appointment-setting follow-ups now dial AUTOMATICALLY once a light grey lead is checked Done, Sebastien's
// script is ready, and its time arrives (East Coast and everywhere else 8 AM Pacific, California / West Coast 10 AM Pacific, Mon-Thu).
// The hourly rachel-followups run asks voice-calls.mjs to start each call through the SAME followup_call_rebecca action the manual
// "Call now with Rebecca" button uses, so every gate there still applies: do-not-call, one call per number per day, duplicate contact,
// already booked, lead's own business hours, monthly budget, caller-ID caps, the Voice Studio silence switch and the dialer blackout.
// Compliance follow-ups (appointment with Jonathan) AND advertising / Sentinel DIY / SwanDesk AI follow-ups (appointment with Tania) both auto-dial: Tania said yes Dec 8 2026. Rebecca makes the call either way.
import { createHash } from "node:crypto";

export const AUTO_MAX_PER_RUN = 3, AUTO_MAX_TRIES = 3;
// Tania, Dec 10 2026, later the same day: she first said Rebecca would be on-demand only, then asked to fix the automatic workflow so Rebecca
// follows the Done check marks and calls for Jonathan's appointments. The newest word wins: automatic dialing stays ON.
// true = Rebecca dials a Done-checked lead by herself at its time; false = only when Tania presses "Call now with Rebecca" (one-word switch, kept tested).
export const REBECCA_AUTO_DIAL = true;
export const AUTO_DIAL_RESUMES = "2027-01-09T00:00:00-08:00"; // Tania: no automatic follow-up calls before this; "Call now" still works
const WEST = ["CA", "OR", "WA", "NV"];

// Server-to-server key: derived from a secret that only exists on the server, so no new setting is needed and nothing is sent to a browser.
export function autoDialKey(env = process.env) {
  const secret = String(env.CARTESIA_API_KEY || ""); if (!secret) return "";
  return createHash("sha256").update("rebecca-auto-dial:v1:" + secret).digest("hex");
}
export function autoKeyMatches(given, env = process.env) {
  const k = autoDialKey(env); const g = String(given || "");
  if (!k || g.length !== k.length) return false;
  let d = 0; for (let i = 0; i < k.length; i++) d |= k.charCodeAt(i) ^ g.charCodeAt(i);
  return d === 0;
}
const pt = (now, o) => new Intl.DateTimeFormat("en-US", Object.assign({ timeZone: "America/Los_Angeles" }, o)).format(now);
export function autoDialDue(c, now = new Date()) {
  if (!c || c.status !== "scheduled" || c.approved !== true || !c.preparedAt || !c.script) return false;
  if (Number(c.autoTries || 0) >= AUTO_MAX_TRIES) return false;
  if (!(Date.parse(c.callAt) <= now.getTime())) return false;
  if (!["Mon", "Tue", "Wed", "Thu"].includes(pt(now, { weekday: "short" }))) return false;
  const h = Number(pt(now, { hour: "numeric", hourCycle: "h23" }));
  if (h < 8 || h >= 15) return false; // 8 AM - 3 PM Pacific
  if (WEST.includes(String(c.state || "").trim().toUpperCase()) && h < 10) return false;
  return true;
}
export const pickAutoDial = (list, now = new Date(), max = AUTO_MAX_PER_RUN) => (Array.isArray(list) ? list : []).filter((c) => autoDialDue(c, now)).sort((a, b) => Date.parse(a.callAt) - Date.parse(b.callAt)).slice(0, max);
// Errors that just mean "not yet" (the lead's own hours) must not use up a try.
export const isWaitError = (msg) => /business hours|outside their|dialer|doesn't place calls right now|switched off/i.test(String(msg || ""));
