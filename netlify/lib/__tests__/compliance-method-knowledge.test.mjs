import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../team.mjs";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import fs from "node:fs";
import { COMPLIANCE_METHOD_BRIEF, JONATHAN_DOCTOR_PHONE_KNOWLEDGE, SENTINEL_DIY_COMPLIANCE_KNOWLEDGE } from "../compliance-method-knowledge.mjs";
import { DISPATCH_JOB_SEARCH_BRIEF } from "../job-search-knowledge.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { validateAssembledPrompt } from "../prompt-safeguards.mjs";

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
  const v = validateAssembledPrompt(withPhoneRules(raw, "jonathanin"), { agentKey: "jonathanin" });
  assert.equal(v.overTarget, false, v.reason);
});
test("Jonathan's OUTBOUND prompt carries it too and stays under Cartesia's hard cap", () => {
  const out = CALL_BLOCKS.jonathan.join("\n\n");
  assert.ok(out.includes(JONATHAN_DOCTOR_PHONE_KNOWLEDGE));
  const v = validateAssembledPrompt(withPhoneRules(out, "jonathan"), { agentKey: "jonathan" });
  assert.equal(v.overHardCap, false, v.reason);
  assert.match(out, /AFTER THE CALL: save the consultation results/); // the after-call/orange/Mariska rule survived the trim
  assert.match(out, /the lead turns orange automatically and Mariska is notified immediately/);
});
test("Sentinel DIY no longer carries the compliance section; the section itself still has no vendor name and no certification claims", () => {
  const src = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.ok(!src.includes("${SENTINEL_DIY_COMPLIANCE_KNOWLEDGE}"), "Tania, Dec 26 2026: Sentinel DIY does not talk compliance in chat");
  assert.ok(!/comp ?ai|trycomp/i.test(SENTINEL_DIY_COMPLIANCE_KNOWLEDGE));
  assert.match(SENTINEL_DIY_COMPLIANCE_KNOWLEDGE, /Never say a site is "HIPAA certified,"/);
});
test("Dispatch alone carries the job-search method (license keywords, honest match, resumes, apply-on-command with no invented facts)", () => {
  assert.ok(AGENTS.dispatch.system.includes("JOB SEARCH, WHEN TANIA"));
  for (const k of ["linda", "sentinel", "mariska", "rosie"]) if (AGENTS[k]) assert.ok(!AGENTS[k].system.includes("JOB SEARCH, WHEN TANIA"), k);
  assert.match(DISPATCH_JOB_SEARCH_BRIEF, /LICENSE AND CERTIFICATION KEYWORDS, EXACT/);
  assert.match(DISPATCH_JOB_SEARCH_BRIEF, /ASK FIRST, THEN BRING THE BEST/);
  assert.match(DISPATCH_JOB_SEARCH_BRIEF, /C-10/);
  assert.match(DISPATCH_JOB_SEARCH_BRIEF, /WRITE OUTSTANDING, PUNCHY RESUMES/);
  assert.match(DISPATCH_JOB_SEARCH_BRIEF, /APPLYING, WHEN TANIA TELLS YOU TO/);
  assert.match(DISPATCH_JOB_SEARCH_BRIEF, /never write that it was submitted unless/); // never claims a submit that did not happen
  assert.match(DISPATCH_JOB_SEARCH_BRIEF, /Do not create accounts, type passwords/);
  assert.match(DISPATCH_JOB_SEARCH_BRIEF, /NEVER INVENT/);
  assert.ok(!/3,000,000|8,000,000/.test(DISPATCH_JOB_SEARCH_BRIEF.replace(/none of its marketing numbers[^.]*\./, "")), "their numbers are not ours");
});
