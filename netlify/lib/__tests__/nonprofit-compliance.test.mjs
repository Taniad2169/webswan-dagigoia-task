import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { NONPROFIT_REG_STACK, NONPROFIT_WHY_MATTERS, NONPROFIT_BUILD_SPEC, NONPROFIT_CALL_BRIEF } from "../nonprofit-compliance-knowledge.mjs";
import { GRACE_SYSTEM } from "../grace-brain.mjs";
import { AGENTS } from "../team.mjs";

const builder = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");

test("the knowledge names the four regulators and the real thresholds", () => {
  for (const s of ["STATE ATTORNEYS GENERAL", "THE IRS", "DEPARTMENT OF JUSTICE", "FEDERAL TRADE COMMISSION", "$250", "$75", "WCAG 2.1 Level AA", "CIPA"]) assert.ok((NONPROFIT_REG_STACK + NONPROFIT_WHY_MATTERS).includes(s), s);
  for (const s of ["Footer identity", "Form 990", "Consent Mode v2", "Sec-GPC", "4.5 to 1", "SITESWAN", "COULD NOT SEE"]) assert.ok(NONPROFIT_BUILD_SPEC.includes(s) || NONPROFIT_BUILD_SPEC.toUpperCase().includes(s.toUpperCase()), s);
});

test("it is careful: 'can' and 'may', courts differ, not legal advice, no invented registrations", () => {
  assert.match(NONPROFIT_WHY_MATTERS, /say "can" and "may", never "will"/);
  assert.match(NONPROFIT_REG_STACK, /courts do not all agree/);
  assert.match(NONPROFIT_REG_STACK, /not legal advice/);
  assert.match(NONPROFIT_BUILD_SPEC, /never write wording from memory/);
  assert.match(NONPROFIT_BUILD_SPEC, /never invent a registration number/);
  assert.match(NONPROFIT_CALL_BRIEF, /never "you will be sued"/);
  assert.match(NONPROFIT_CALL_BRIEF, /Never promise funding/);
  assert.ok(NONPROFIT_CALL_BRIEF.length < 900, "the call version stays short");
});

test("Grace has all of it (visitor answers and document preparation)", () => {
  for (const k of [NONPROFIT_REG_STACK, NONPROFIT_WHY_MATTERS, NONPROFIT_BUILD_SPEC]) assert.ok(GRACE_SYSTEM.includes(k));
});

test("builders get the full spec, talkers get the short one", () => {
  for (const k of ["claude", "sentinel"]) { assert.ok(AGENTS[k].system.includes(NONPROFIT_BUILD_SPEC), k); assert.ok(AGENTS[k].system.includes(NONPROFIT_REG_STACK), k); }
  for (const k of ["linda", "george", "rebecca", "jenna", "sebastien"]) { assert.ok(AGENTS[k].system.includes(NONPROFIT_CALL_BRIEF), k); assert.ok(!AGENTS[k].system.includes(NONPROFIT_BUILD_SPEC), k + " does not need the build spec"); }
  assert.ok(!AGENTS.dispatch.system.includes(NONPROFIT_BUILD_SPEC));
  assert.doesNotMatch(builder, /\$\{NONPROFIT_(REG_STACK|BUILD_SPEC)\}/, "Tania, Dec 26 2026: Sentinel DIY does not talk compliance in chat");
});

test("the short nonprofit pitch is in Jenna's and Rebecca's phone scripts and stays under the phone cap", async () => {
  const { NONPROFIT_PHONE_PITCH } = await import("../nonprofit-compliance-knowledge.mjs");
  const { CALL_BLOCKS } = await import("../call-scripts.mjs");
  assert.ok(NONPROFIT_PHONE_PITCH.length < 560);
  assert.match(NONPROFIT_PHONE_PITCH, /never promise funding/i);
  for (const a of ["jenna", "rebecca"]) assert.ok(CALL_BLOCKS[a].join("\n").includes(NONPROFIT_PHONE_PITCH), a + " has the nonprofit pitch");
});
