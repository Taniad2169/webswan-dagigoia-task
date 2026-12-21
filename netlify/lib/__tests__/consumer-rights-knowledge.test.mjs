import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../team.mjs";
import { CONSUMER_RIGHTS_BRIEF, CONSUMER_RIGHTS_SHORT } from "../consumer-rights-knowledge.mjs";

// Tania, Dec 2026: the DoNotPay method goes to Jonathan in Voice Studio (key "linda"), and nobody else in this office.
test("Jonathan (linda) carries the consumer-rights method exactly once; no other agent does", () => {
  for (const [k, a] of Object.entries(AGENTS)) {
    const n = a.system.split("CONSUMER RIGHTS SELF-HELP, THE DONOTPAY-STYLE METHOD").length - 1;
    assert.equal(n, k === "linda" ? 1 : 0, k);
  }
});
test("it is legal information, never legal advice; honest about payment apps; never invents or threatens; never takes secrets", () => {
  for (const b of [CONSUMER_RIGHTS_BRIEF, CONSUMER_RIGHTS_SHORT]) {
    assert.match(b, /not a lawyer/);
    assert.match(b, /never promise a result|never promises a result/);
    assert.match(b, /(card number, a password|card number or a password)/);
    assert.match(b, /Zelle/);
  }
  assert.match(CONSUMER_RIGHTS_BRIEF, /never invent a right, a statute number or a deadline/);
  assert.match(CONSUMER_RIGHTS_BRIEF, /never threaten a lawsuit that will not be filed/);
  assert.match(CONSUMER_RIGHTS_BRIEF, /never tell them to provoke a call/);
  assert.match(CONSUMER_RIGHTS_BRIEF, /licensed attorney or a legal-aid office/);
  assert.ok(!/DoNotPay'?s? (users|numbers)|372 letters|\$150\+|100\+ (AI|products)/.test(CONSUMER_RIGHTS_BRIEF + CONSUMER_RIGHTS_SHORT), "their marketing numbers are not ours");
});
test("the short version (for SwanDesk AI) is small enough for a small prompt", () => {
  assert.ok(CONSUMER_RIGHTS_SHORT.length < 1900, String(CONSUMER_RIGHTS_SHORT.length));
});
