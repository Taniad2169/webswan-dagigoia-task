// Dec 5 2026: regression test for the application-level industry gate (netlify/lib/dialer-plan.mjs). This is
// the backend pre-call validation that must stop an unauthorized-industry lead (travel, real estate,
// restaurants, etc.) from ever being dialed, independent of anything an agent's own prompt might do.
import test from "node:test";
import assert from "node:assert/strict";
import { industryCheck } from "../dialer-plan.mjs";

test("industryCheck: authorized industries (medical, dental, legal) pass", () => {
  assert.equal(industryCheck({ business: "Smith Family Dentistry" }).ok, true);
  assert.equal(industryCheck({ business: "Downtown Urgent Care Clinic" }).ok, true);
  assert.equal(industryCheck({ business: "Garcia & Lopez, Attorneys at Law" }).ok, true);
  assert.equal(industryCheck({ notes: "orthodontics practice, new patient intake" }).ok, true);
});

test("industryCheck: prohibited industries (travel, real estate, restaurants) are blocked with a clear reason", () => {
  const r1 = industryCheck({ business: "Sunset Travel Agency" });
  assert.equal(r1.ok, false);
  assert.match(r1.reason, /unauthorized industry/i);
  const r2 = industryCheck({ business: "Bayview Realty Group" });
  assert.equal(r2.ok, false);
  const r3 = industryCheck({ business: "The Garden Bistro" });
  assert.equal(r3.ok, false);
});

test("industryCheck: missing or ambiguous industry (no signal at all) is blocked, never allowed by default", () => {
  const r = industryCheck({ business: "Apex Solutions LLC" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /missing or ambiguous/i);
  const empty = industryCheck({});
  assert.equal(empty.ok, false);
});

test("industryCheck: a prohibited match wins even if an authorized-sounding word is also present", () => {
  // e.g. a travel agency that happens to mention "medical tourism" -- prohibited must take precedence
  const r = industryCheck({ business: "Global Medical Tourism & Travel Co" });
  assert.equal(r.ok, false);
  assert.match(r.reason, /unauthorized industry/i);
});

test("industryCheck: reads across business/name/campaign/findings/notes/industry fields, not just one", () => {
  assert.equal(industryCheck({ business: "123 Main St LLC", industry: "dental" }).ok, true);
  assert.equal(industryCheck({ business: "123 Main St LLC", notes: "chiropractic adjustment follow-up" }).ok, true);
});

test("industryCheck: never throws on null/undefined input -- always returns a safe, blocked default", () => {
  assert.equal(industryCheck(null).ok, false);
  assert.equal(industryCheck(undefined).ok, false);
});
