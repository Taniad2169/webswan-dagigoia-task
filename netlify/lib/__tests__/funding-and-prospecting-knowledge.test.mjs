import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../team.mjs";
import { DISPATCH_LOAN_FINDER_BRIEF, DISPATCH_PROSPECT_SIGNALS_BRIEF } from "../funding-and-prospecting-knowledge.mjs";

// Tania, Dec 2026: Dispatch learns to find loans for any situation and to find clients by signals. Dispatch only.
test("Dispatch alone carries the loan-finder and the signal method", () => {
  for (const [k, a] of Object.entries(AGENTS)) {
    const has = a.system.includes("LOAN FINDER, WHEN TANIA") && a.system.includes("THE SIGNAL METHOD");
    assert.equal(has, k === "dispatch", k);
  }
  assert.equal(AGENTS.dispatch.system.split("LOAN FINDER, WHEN TANIA").length, 2, "carried exactly once");
  assert.equal(AGENTS.dispatch.system.split("THE SIGNAL METHOD").length, 2, "carried exactly once");
});
test("loan finder: asks first, cheapest first, real cost as arithmetic, verifies lenders, never applies for her", () => {
  const b = DISPATCH_LOAN_FINDER_BRIEF;
  assert.match(b, /ASK FIRST, ONE SHORT ROUND/);
  assert.match(b, /Never ask for an SSN, a bank login, an account number or an ID/);
  assert.match(b, /CHEAPEST FIRST/);
  assert.match(b, /total payback = amount x factor/);
  assert.match(b, /bad or no credit/i);
  assert.match(b, /VERIFY EVERY LENDER/);
  assert.match(b, /BEFORE the money is paid out/); // advance-fee scam
  assert.match(b, /never apply, fill in a form, enter an SSN, bank number or password, or sign for anyone/);
  assert.match(b, /not a lender, a broker or a financial advisor/);
  assert.match(b, /check the state's licensing rule/);
  assert.match(b, /never name the page-source tools themselves/);
});
test("signal method: public info only, verified vs not, never claims a violation, nothing contacted or dialed on its own", () => {
  const b = DISPATCH_PROSPECT_SIGNALS_BRIEF;
  assert.match(b, /VERIFIED \(and where\) or NOT VERIFIED/);
  assert.match(b, /Never guess an email or a phone number/);
  assert.match(b, /never claim a violation/);
  assert.match(b, /never contact anyone or add anyone to the dialer on your own/);
  assert.match(b, /PUBLIC INFORMATION ONLY/);
  assert.match(b, /never named to a prospect/);
});
test("no vendor marketing numbers leak in as our facts; the loan brief names no marketplace at all; the signal brief names its four method sources only to say they are never named to a prospect", () => {
  const all = DISPATCH_LOAN_FINDER_BRIEF + DISPATCH_PROSPECT_SIGNALS_BRIEF;
  assert.ok(!/520,000|\$17B|180\+|2\.7M|\$76M|500,000|195M|35M|\$5,000,000/.test(all));
  assert.ok(!/Lendio|Boundless|Uplyft|Nav\b/.test(all), "marketplace names stay out of the loan brief");
  assert.match(DISPATCH_PROSPECT_SIGNALS_BRIEF, /never named to a prospect, never described as something WebSwan runs/);
});
