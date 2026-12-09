import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fallbackRachelScript } from "../rachel-pipeline.mjs";
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");

test("Rebecca's follow-up script: Jonathan appointment, rebuttals, office administrator, no Mariska ad pitch for compliance", () => {
  const s = fallbackRachelScript({ kind: "compliance", name: "Smith", email: "dr@x.com" });
  assert.ok(/Jonathan, our Compliance Intelligence Director/.test(s));
  assert.ok(/office administrator or practice manager/.test(s));
  assert.ok(/PUSHBACK/.test(s) && /not interested/i.test(s));
  assert.ok(!/Mariska/.test(s), "no ad pitch on a compliance follow-up");
  assert.ok(/Dr\. Smith/.test(s));
  assert.ok(/Mariska/.test(fallbackRachelScript({ kind: "advertising" })), "advertising keeps its own script");
});

test("Sebastien's script instructions and Rebecca's brief: who spoke and when, word for word, administrator, rebuttals", () => {
  const rp = read("../rachel-pipeline.mjs");
  assert.ok(rp.includes("PUNCHY, WORD FOR WORD") && rp.includes("office administrator or practice manager") && rp.includes("WHEN (use the week wording"));
  assert.ok(rp.includes("weekPhrase(x.at)") && /nameOfAgent\[aid\]/.test(rp));
  const vc = read("../../functions/voice-calls.mjs");
  assert.ok(vc.includes("FOLLOW IT WORD FOR WORD") && vc.includes("name === \"rebecca\" ? 9000"));
  const tm = read("../../functions/team.mjs");
  assert.ok(tm.includes("fallbackRachelScript({ kind: \"compliance\"") && tm.includes("const snap = b.lead"));
});

test("Tania's standing 'did the doctor ask for it?' rebuttal reaches Jenna, Jonathan, Rachel and Rebecca's scripts, word for word", async () => {
  const { PUSHBACK_REBUTTAL } = await import("../pushback-rebuttal.mjs");
  const { CALL_BLOCKS } = await import("../call-scripts.mjs");
  const { JENNA_COMPLIANCE_TASK } = await import("../dialer-plan.mjs");
  for (const key of ["jonathan"]) assert.ok(CALL_BLOCKS[key].join("\n").includes("When was your website last audited?"), key); assert.ok(CALL_BLOCKS.jenna.join("\n").includes("When was your website last audited?")); assert.ok(!CALL_BLOCKS.rachel.join("\n").includes("last audited") && CALL_BLOCKS.rachel.join("\n").includes("INBOUND ONLY (Tania, Dec 8 2026)")); assert.ok(CALL_BLOCKS.rebecca.join("\n").includes("last audited") && CALL_BLOCKS.rebecca.join("\n").includes("YOU MAKE THE LIGHT GREY CALLS"));
  assert.ok(CALL_BLOCKS.jenna.join("\n").includes("It's like your car"));
  assert.ok(PUSHBACK_REBUTTAL.includes("state penalties and lawsuits are real"));
  assert.ok(read("../dialer-plan.mjs").includes("${PUSHBACK_REBUTTAL}"));
  assert.ok(read("../rachel-pipeline.mjs").includes('fullScript += "\\n\\n" + PUSHBACK_REBUTTAL'));
  assert.ok(JENNA_COMPLIANCE_TASK.length > 1000);
});

test("Rebecca's compliance follow-up script (Tania, Dec 8 2026) is in her prompt and mandatory in every follow-up call brief", async () => {
  const { REBECCA_COMPLIANCE_SCRIPT: S } = await import("../rebecca-compliance-script.mjs");
  const { CALL_BLOCKS } = await import("../call-scripts.mjs");
  for (const t of ["Jenna called last week from WDS Digital Compliance", "office manager or administrator", "admin day", "patient retention", "Are you in front of a computer?", "designs@thewebswan.com", "Who is the best person to go over the findings with?", "HIPAA concern"]) assert.ok(S.toLowerCase().includes(t.toLowerCase()), t);
  const live = CALL_BLOCKS.rebecca.join("\n");
  assert.ok(live.includes("MANDATORY, word for word") && live.includes("Jenna called last week from WDS Digital Compliance"));
  const vc = read("../../functions/voice-calls.mjs");
  assert.ok(vc.includes("REBECCA_COMPLIANCE_SCRIPT") && vc.includes("MANDATORY: use this COMPLIANCE FOLLOW-UP SCRIPT"));
});
