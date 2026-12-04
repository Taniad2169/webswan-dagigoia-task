// Dialer safety, the single most important permission check in the repo: DIALER_OFF must always be checked
// first and win over everything else. Confirmed current, correct state (Tania, Dec 5 2026): alek, monica and
// sebastien permanently off; "rebecca" (Mariska's on-demand outbound line) deliberately NOT on this list.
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

test("dialerOff: Jenna, George and Rachel(out) are never on the permanent off-list", () => {
  assert.equal(dialerOff("jenna"), false);
  assert.equal(dialerOff("george"), false);
  assert.equal(dialerOff("rachelout"), false);
});

test("dialerOff: a language-suffixed key (george_es, alek_pt) resolves to its base agent", () => {
  assert.equal(dialerOff("george_es"), false);
  assert.equal(dialerOff("alek_pt"), true);
  assert.equal(dialerOff("monica_es"), true);
});

test("dialerOff: DIALER_OFF is exactly the 3 names Tania confirmed, nothing more, nothing less", () => {
  assert.deepEqual([...DIALER_OFF].sort(), ["alek", "monica", "sebastien"]);
});

test("callerAllowed: an agent on DIALER_OFF is never allowed, no matter what silencedAgents says", () => {
  assert.equal(callerAllowed("alek", {}), false);
  assert.equal(callerAllowed("sebastien", { sebastien: null }), false);
});
