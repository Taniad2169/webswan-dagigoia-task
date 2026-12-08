// Dialer safety, the single most important permission check in the repo: DIALER_OFF must always be checked
// first and win over everything else. Current state (Tania, Dec 7 2026): alek, monica, sebastien, george (retired)
// and rachelout (outbound follow-ups moved to Rebecca) permanently off; "rebecca" (on-demand caller) deliberately
// NOT on this list.
import test from "node:test";
import assert from "node:assert/strict";
import { dialerOff, DIALER_OFF, callerAllowed } from "../dialer-plan.mjs";

test("dialerOff: Alek, Monica and Sebastien are permanently off", () => {
  assert.equal(dialerOff("alek"), true);
  assert.equal(dialerOff("monica"), true);
  assert.equal(dialerOff("sebastien"), true);
});

test("dialerOff: Rebecca/Mariska's on-demand outbound line is NOT on the permanent off-list", () => {
  assert.equal(dialerOff("rebecca"), false, "she was deliberately taken off this list Dec 1 so on-demand calling works");
});

test("dialerOff: Jenna, Rachel INBOUND, Jennifer, Jonathan and Rebecca are never on the permanent off-list", () => {
  for (const a of ["jenna", "rachel", "jennifer", "jonathan", "rebecca", "rebeccain"]) assert.equal(dialerOff(a), false, a);
});

test("dialerOff: George (retired Dec 7 2026) and rachelout (follow-ups moved to Rebecca) are on the permanent off-list", () => {
  assert.equal(dialerOff("george"), true);
  assert.equal(dialerOff("george_es"), true);
  assert.equal(dialerOff("rachelout"), true);
  assert.equal(callerAllowed("george", {}), false);
  assert.equal(callerAllowed("rachelout", {}), false);
});

test("dialerOff: rachelout does not accidentally block Rachel's inbound key by base-name matching", () => {
  assert.equal(dialerOff("rachel"), false);
  assert.equal(dialerOff("rachel_es"), false);
});

test("dialerOff: a language-suffixed key (george_es, alek_pt) resolves to its base agent", () => {
  assert.equal(dialerOff("george_es"), true); // Dec 7 2026: George retired
  assert.equal(dialerOff("alek_pt"), true);
  assert.equal(dialerOff("monica_es"), true);
});

test("dialerOff: DIALER_OFF is exactly the 5 names Tania confirmed, nothing more, nothing less", () => {
  assert.deepEqual([...DIALER_OFF].sort(), ["alek", "george", "monica", "rachelout", "sebastien"]);
});

test("callerAllowed: an agent on DIALER_OFF is never allowed, no matter what silencedAgents says", () => {
  assert.equal(callerAllowed("alek", {}), false);
  assert.equal(callerAllowed("sebastien", { sebastien: null }), false);
});
