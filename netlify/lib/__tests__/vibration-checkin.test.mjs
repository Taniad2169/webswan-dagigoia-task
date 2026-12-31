import test from "node:test";
import assert from "node:assert/strict";
import { VIBRATION_CORE, VIBRATION_FOR_TATIANA, VIBRATION_FOR_MARISKA } from "../vibration-checkin-knowledge.mjs";
import { TATIANA_SYSTEM } from "../tatiana-assistant-brain.mjs";
import { AGENTS } from "../team.mjs";
const count = (hay, needle) => hay.split(needle).length - 1;
const HEAD = "VIBRATION CHECK-IN (Tania's request, Dec 30 2026)";

test("the vibration check-in is wired once into Tatiana and Mariska and into no other brain", () => {
  assert.equal(count(TATIANA_SYSTEM, HEAD), 1);
  assert.equal(count(AGENTS.mariska.system, HEAD), 1);
  for (const [k, a] of Object.entries(AGENTS)) if (k !== "mariska") assert.equal(count(a.system, HEAD), 0, k);
  assert.match(TATIANA_SYSTEM, /TATIANA'S PART/); assert.match(AGENTS.mariska.system, /MARISKA'S PART/);
  assert.ok(!VIBRATION_FOR_TATIANA.includes("MARISKA'S PART") && !VIBRATION_FOR_MARISKA.includes("TATIANA'S PART"));
});

test("it is honest about Spirio: no public test, never claims to have taken it, no copied wording, no promises", () => {
  assert.match(VIBRATION_CORE, /has no test and no exercises/); assert.match(VIBRATION_CORE, /Never claim you took it/);
  assert.match(VIBRATION_CORE, /never repeat its questions/); assert.match(VIBRATION_CORE, /never recommend subscribing/);
  assert.match(VIBRATION_CORE, /not something that can be measured/); assert.match(VIBRATION_CORE, /Never say it can attract clients, money or any outcome/);
  assert.match(VIBRATION_CORE, /not a copy of anything on that site/);
  assert.match(VIBRATION_CORE, /plain word, not a score/);
});

test("it carries the safety lines and stays inside the size limits", () => {
  for (const s of ["988", "no breath-holding", "stop if she feels dizzy", "Never diagnose", "not medical or mental health care", "one concrete step she controls"]) assert.ok(VIBRATION_CORE.includes(s), s);
  assert.ok(VIBRATION_CORE.length < 7000, "core " + VIBRATION_CORE.length);
  assert.ok(VIBRATION_FOR_TATIANA.length < 7500 && VIBRATION_FOR_MARISKA.length < 7500);
  assert.ok(!/[\w.-]+@[\w.-]+\.\w+/.test(VIBRATION_CORE), "no email addresses");
  assert.equal((VIBRATION_CORE.match(/\bfree\b/gi) || []).length, 0);
  assert.ok(!/\b(he|He|his|His|him|himself|HE|HIS|HIM)\b/.test(VIBRATION_FOR_TATIANA), "Tatiana's brain forbids male pronouns");
});

test("Mariska keeps Tania's own meditation as the base and Tatiana keeps it out of campaigns", () => {
  assert.match(VIBRATION_FOR_MARISKA, /use hers as the base exactly as she does it; do not replace her version/);
  assert.match(VIBRATION_FOR_MARISKA, /re-check the same six questions after/);
  assert.match(VIBRATION_FOR_TATIANA, /Keep it out of campaigns and emails unless she asks/);
  assert.equal(count(VIBRATION_CORE, "\n1. Body:"), 1); assert.equal(count(VIBRATION_CORE, "\n6. Calm:"), 1);
  for (const s of ["\n7. Mornings:", "\n8. Patterns:", "\n9. Direction:", "\n10. Sleep:"]) assert.equal(count(VIBRATION_CORE, s), 1, s);
  assert.match(VIBRATION_CORE, /never tell her what a sign means or that one is coming/);
  assert.match(VIBRATION_CORE, /if trouble sleeping lasts weeks, suggest a doctor gently/);
  assert.match(VIBRATION_CORE, /no copied questions or answer choices/);
  for (const q of ["\n11. Wants:", "\n12. Getting there:", "\n13. Faith and spirit:", "\n14. Gladness:", "\n15. In the way:", "\n16. Next:"]) assert.equal(count(VIBRATION_CORE, q), 1, q);
  assert.match(VIBRATION_CORE, /never push a belief or a religion/); assert.match(VIBRATION_CORE, /save nothing unless she says yes/);
  assert.match(VIBRATION_CORE, /never promise the answers will bring it/);
  assert.ok(!/waking up frequently|difficulty falling asleep|suffering from insomnia|still figuring it out|i feel free/i.test(VIBRATION_CORE), "none of the quiz's own answer wording");
});
