import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../team.mjs";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import { COMPLIANCE_METHOD_BRIEF, JONATHAN_DOCTOR_PHONE_KNOWLEDGE } from "../compliance-method-knowledge.mjs";

// Tania, Dec 20 2026: the compliance-check method (from the Comp AI page source) goes to Jonathan, Dispatch and Sentinel, and the short
// doctor-phone version to Jonathan's phone line -- and nobody else gets it unasked.
test("Jonathan (linda), Dispatch and Sentinel carry the compliance-check method; others do not", () => {
  for (const k of ["linda", "dispatch", "sentinel"]) assert.ok(AGENTS[k].system.includes("THE COMPLIANCE-CHECK METHOD"), k);
  for (const k of ["mariska", "rosie", "rachel"]) if (AGENTS[k]) assert.ok(!AGENTS[k].system.includes("THE COMPLIANCE-CHECK METHOD"), k + " must not carry it");
});
test("the brief is method-only: never named to a prospect, no vendor marketing numbers, no certification claims", () => {
  assert.match(COMPLIANCE_METHOD_BRIEF, /never named to a client or prospect/);
  assert.match(COMPLIANCE_METHOD_BRIEF, /no official "HIPAA certified" badge/);
  assert.ok(!/1,000\+|4\.7|6 days to audit-ready/.test(COMPLIANCE_METHOD_BRIEF.replace(/none of its marketing numbers[^)]*\)/, "")), "their marketing numbers are not ours");
  assert.ok(!/comp ?ai/i.test(JONATHAN_DOCTOR_PHONE_KNOWLEDGE), "the phone line never carries the vendor's name");
});
test("Jonathan's phone line has the doctor knowledge and still fits the internal budget", () => {
  const raw = CALL_BLOCKS.jonathanin.join("\n\n");
  assert.ok(raw.includes(JONATHAN_DOCTOR_PHONE_KNOWLEDGE));
  assert.match(raw, /HIPAA certified/);
  assert.ok(!CALL_BLOCKS.jonathan.join("\n").includes("DOCTOR KNOWLEDGE:"), "the outbound prompt (at its cap) is untouched");
});
