// Tania, Dec 12 2026: "jenna is off for the season boo she shouldn't be on dialer love she is off until after the
// 7th of january". A dated leave, not the permanent DIALER_OFF list, so she comes back on her own on Jan 8 2027.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { seasonalOff, SEASONAL_OFF, callerAllowed, dialerOff, STANDING_PLAN, STANDING_PLAN_DAYS } from "../dialer-plan.mjs";
import { dialerModeFor } from "../dialer-mode.mjs";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");

// Pin the clock so these pass on any day, not only when the calendar agrees -- the lesson from the three
// clock-dependent tests found red on Sat Dec 12 2026.
function onDate(iso, fn) {
  const Real = Date, pinned = new Real(iso).getTime();
  class Pinned extends Real {
    constructor(...a) { return a.length ? new Real(...a) : new Real(pinned); }
    static now() { return pinned; }
  }
  globalThis.Date = Pinned;
  try { return fn(); } finally { globalThis.Date = Real; }
}

test("Jenna is off through Jan 7 2027 and back on Jan 8, with nothing to switch back on", () => {
  assert.equal(SEASONAL_OFF.until.jenna, "2027-01-07", "the last day off, inclusive");
  for (const d of ["2026-12-12", "2026-12-14", "2026-12-25", "2027-01-01", "2027-01-07"]) {
    assert.equal(seasonalOff("jenna", d), true, "off on " + d);
  }
  for (const d of ["2027-01-08", "2027-01-11", "2027-02-01"]) {
    assert.equal(seasonalOff("jenna", d), false, "back on " + d);
  }
});

test("she is NOT on the permanent list -- the leave expires instead of needing to be undone", () => {
  assert.ok(!dialerOff("jenna"), "DIALER_OFF is permanent and unconditional; her leave is dated, so she must not be on it");
  assert.ok(Object.keys(SEASONAL_OFF.until).includes("jenna"));
});

test("the dialer refuses her on a campaign day during the leave, and takes her back after it", () => {
  // Monday Dec 14 2026 is a standing-plan day, so without the leave she WOULD be dialing.
  assert.ok(STANDING_PLAN_DAYS.has("mon"), "Monday is a calling day");
  assert.ok(Object.keys(STANDING_PLAN.agents).includes("jenna"), "and the standing plan names her -- this is what had to be gated");
  onDate("2026-12-14T19:00:00Z", () => {
    assert.equal(callerAllowed("jenna", {}), false, "Monday during the leave: refused");
  });
  // Monday Jan 11 2027, after the leave.
  onDate("2027-01-11T19:00:00Z", () => {
    assert.equal(callerAllowed("jenna", {}), true, "Monday after the leave: calling again, with no change to make");
  });
});

test("Voice Studio and Mariska's report say WHY, in plain English", () => {
  onDate("2026-12-14T19:00:00Z", () => {
    const m = dialerModeFor("jenna", {});
    assert.equal(m.mode, "off");
    assert.equal(m.allowedRightNow, false);
    assert.match(m.reason, /seasonal leave until 2027-01-07/);
    assert.ok(!/not a campaign day/.test(m.reason), "the reason must be the leave, not a misleading day-of-week message");
  });
  onDate("2027-01-11T19:00:00Z", () => {
    assert.notEqual(dialerModeFor("jenna", {}).mode, "off", "after the leave she reads as callable again");
  });
});

test("nobody else is affected", () => {
  for (const d of ["2026-12-14", "2027-01-01"]) {
    for (const a of ["rachel", "rachelout", "jennifer", "jonathan", "rebecca", "george", "monica", "alek", "sebastien"]) {
      assert.equal(seasonalOff(a, d), false, a + " must not be caught by Jenna's leave on " + d);
    }
  }
  // Rachel's INBOUND line especially: she answers the 316 number and is not a dialer caller at all.
  assert.equal(seasonalOff("rachel", "2026-12-14"), false);
  // A suffixed key still resolves to its base agent, the way dialerOff does.
  assert.equal(seasonalOff("jenna_es", "2026-12-14"), true, "a suffixed Jenna key is still Jenna");
  assert.equal(seasonalOff("", "2026-12-14"), false);
  assert.equal(seasonalOff(undefined, "2026-12-14"), false);
});

test("the campaign dialer itself is gated, not just the shared gate", () => {
  // voice-autodial.mjs does NOT route through callerAllowed() -- it reads planActive()/planWindow()/planCap()
  // directly -- so a gate only in dialer-plan.mjs would read as correct and still let it call her.
  const va = read("../../functions/voice-autodial.mjs");
  assert.match(va, /import \{[^}]*\bseasonalOff\b[^}]*\} from "\.\.\/lib\/dialer-plan\.mjs"/, "it must import the check");
  assert.match(va, /if \(seasonalOff\(lead\.agent\) \|\| \(!lead\.agent && seasonalOff\(s\.agent\)\)\) continue;/,
    "checked on the lead's own owner, beside the permanent-off check");
  assert.match(va, /if \(seasonalOff\(PLAN \? planName : \(lead\.agent \|\| s\.agent \|\| ""\)\)\) continue;/,
    "and on the caller who would actually place it -- with a plan active that is planName, not lead.agent");
  // It must skip by `continue`, leaving the lead queued, never marking it skipped -- her queue survives the leave.
  const lines = va.split("\n").filter((l) => /seasonalOff\(/.test(l) && /continue;/.test(l));
  assert.equal(lines.length, 2, "both guards present");
  for (const l of lines) assert.ok(!/status = "skipped"/.test(l), "leads stay queued, nothing is discarded");
});
