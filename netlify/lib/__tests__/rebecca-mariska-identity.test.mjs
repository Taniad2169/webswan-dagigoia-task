// Dec 5 2026: regression test for the identity-separation requirement in the CEO's Executive Directive --
// Rebecca introduces herself as Rebecca (never Mariska), and Mariska's own script introduces HER as Mariska.
// This is exactly the kind of regression the Nov 25 "Mariska Verna merge" created (Rebecca saying "Hi, this
// is Mariska Verna" on her own calls) and that this directive explicitly reverses.
import test from "node:test";
import assert from "node:assert/strict";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import * as CallScripts from "../call-scripts.mjs";

test("Rebecca introduces herself as Rebecca, never as Mariska, on her own calls", () => {
  const [how, script] = CALL_BLOCKS.rebecca;
  assert.match(script, /Hi, this is Rebecca/);
  assert.doesNotMatch(script, /Hi, this is Mariska/);
  assert.match(how, /you are Rebecca/i);
});

test("Rebecca's static prompt never conducts the full sales consultation or closes a sale herself", () => {
  const [how] = CALL_BLOCKS.rebecca;
  assert.match(how, /never conduct the full sales consultation/i);
  assert.match(how, /never close a sale/i);
});

test("Rebecca is campaign-gated in her own permanent instructions", () => {
  const [how] = CALL_BLOCKS.rebecca;
  assert.match(how, /CAMPAIGN LOCK/i);
  assert.match(how, /never independently switch campaigns/i);
});

test("Rebecca's static prompt never hands out Rachel's phone number (that was the pre-Dec-5 architecture)", () => {
  const [how, script, reb] = CALL_BLOCKS.rebecca;
  assert.doesNotMatch(how + script + reb, /three one six.*two four eight.*six eight three nine/i);
});

test("mariska is NOT wired into the live CALL_BLOCKS sync map yet (no live agent provisioned)", () => {
  assert.equal("mariska" in CALL_BLOCKS, false);
});

test("Mariska's calling scripts are permanently removed, not just unused (CEO/CSO, Dec 5 2026: telephone project cancelled for good)", () => {
  const exported = Object.keys(CallScripts);
  assert.equal(exported.some((k) => k.startsWith("MARISKA")), false, "no MARISKA_* export should exist in call-scripts.mjs anymore");
});
