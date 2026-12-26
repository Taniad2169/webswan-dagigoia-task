// Tania, Dec 7 2026 decisions: Jenna always says her name first, has one approved warm close (no penalty/lawsuit
// promise), lets the person answer before hanging up; Rachel (inbound) always takes a message for Tania, never transfers.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { planTaskFor, JENNA_COMPLIANCE_TASK, JENNA_ATTORNEY_TASK } from "../dialer-plan.mjs";
import { validateAssembledPrompt } from "../prompt-safeguards.mjs";
import { isTaniaMessage } from "../../functions/rachel-after-call.mjs";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const CLOSE = "Rebecca will follow up to arrange a brief appointment with Jonathan, our Compliance Intelligence Director, to review the findings and available solutions and help";
const BAD_PROMISE = /prevent a state penalty|prevention\.|state penalty and lawsuit|state penalty or a lawsuit|lawsuit risk|doesn't run into/i;
const jenna = CALL_BLOCKS.jenna.join("\n");
const tasks = { doctor: JENNA_COMPLIANCE_TASK, attorney: JENNA_ATTORNEY_TASK };

test("Jenna: every opening starts with her name ('Hi, this is Jenna'), never the business echo", () => {
  assert.ok(CALL_BLOCKS.jenna[1].includes('"Hi, this is Jenna with WDS Compliance. Is Dr. {{lead_name}} available?"') && !/"Hi, this is Jenna\. How is it going\?/.test(CALL_BLOCKS.jenna[1]), "Dec 9: no 'How is it going?' in the doctor opening");
  for (const [k, t] of Object.entries(tasks)) assert.ok(t.includes('your very first sentence is: "Hi, this is Jenna'), k + " task opening");
  assert.ok(/CALLER: never answer as or echo the business|you are the CALLER/i.test(CALL_BLOCKS.jenna[0] + tasks.doctor));
  const rules = withPhoneRules(jenna, "jenna");
  assert.ok(/begins "Hi, this is Jenna"/.test(rules) && /wins over your call brief/.test(rules), "phone-rules persona carries the hard rule");
  assert.ok(!/begins "Hi, this is Jenna"/.test(withPhoneRules("x".repeat(300), "george")), "other agents unaffected");
  const src = read("../../functions/rachel-after-call.mjs");
  // Dec 25 2026: the opening lives once, in YOUR SCRIPT; the old synced MUST-SAY copy is retired from her live prompt
  assert.ok(/const MUST_SAY_AGENTS = \[\];/.test(src) && /jenna: \[[^\n]*MUST-SAY GREETING AND CLOSING/.test(src), "MUST-SAY block retired for Jenna");
});

test("Jenna: NY/NJ/PA/CT greeting wording is untouched", () => {
  const pr = read("../phone-rules.mjs");
  assert.ok(pr.includes('"Hi, this is {{AGENT_NAME}}. Is {{lead_name}} available?"'));
  assert.ok(pr.includes('"Hi, this is {{AGENT_NAME}}. Is the doctor/attorney available?"'));
});

test("Jenna: Tania's Dec 7 doctor script is word-for-word in her baseline, per-call task and must-say block", () => {
  const DOC_CLOSE = "Thank you. Rebecca will be calling to set the 10-minute appointment with Jonathan, our Compliance Intelligence Director, to go over the findings. Goodbye, have a nice rest of your day."; // Dec 25 2026 master prompt close
  const REBUT = "Plaintiff firms now run automated scans on doctors' websites. They look for two things: accessibility barriers on appointment booking and patient forms, and tracking pixels on appointment pages. Under HIPAA that can count as PHI (protected health information). The pixel issue is the bigger one for doctors.";
  const flat = (x) => x.replace(/\s+/g, " ");
  assert.ok(flat(CALL_BLOCKS.jenna[1]).includes(DOC_CLOSE), "baseline script close");
  assert.ok(flat(CALL_BLOCKS.jenna[2] || CALL_BLOCKS.jenna.join(" ")).includes(REBUT), "baseline rebuttal");
  assert.ok(flat(JENNA_COMPLIANCE_TASK).includes(DOC_CLOSE), "per-call task close");
  assert.ok(flat(JENNA_COMPLIANCE_TASK).includes("I just need the best email to send the doctor the audit report concerning HIPAA, ADA and cookie privacy compliance"), "per-call task email ask");
  const ms = read("../../functions/rachel-after-call.mjs");
  assert.ok(/const MUST_SAY_AGENTS = \[\];/.test(ms), "no second copy of the close in a synced MUST-SAY block (Dec 25 2026)");
  assert.ok(!/office administrator/.test(jenna), "doctor-or-administrator question gone from Jenna");
  assert.ok(!ms.includes("Rebecca will follow up to arrange a brief appointment with Jonathan"), "old close gone from must-say");
});

test("Jenna: lets the person answer, then closes with the master-prompt goodbye; shared GOODBYE_RULE untouched for others", () => {
  assert.ok(/Close with "Goodbye, have a nice rest of your day\." and end the call/.test(CALL_BLOCKS.jenna[0]));
  assert.ok(/never interrupt or talk over anyone/i.test(CALL_BLOCKS.jenna[0]));
  assert.ok(/wait for them to answer \("goodbye"/.test(CALL_BLOCKS.rachelout[0] + CALL_BLOCKS.jonathan[0] + CALL_BLOCKS.monica[0]), "other agents keep the shared GOODBYE_RULE");
});

test("Jenna and Rachel assembled prompts stay under the Cartesia hard cap", () => {
  for (const k of ["jenna", "rachel"]) {
    const c = validateAssembledPrompt(withPhoneRules(CALL_BLOCKS[k].join("\n\n"), k), { agentKey: k });
    assert.equal(c.overHardCap, false, k + ": " + c.reason);
  }
});

test("Rachel: never transfers to Tania, always takes a message", () => {
  const rules = withPhoneRules(CALL_BLOCKS.rachel.join("\n\n"), "rachel");
  assert.ok(/NEVER transfer or connect a caller to Tania live/.test(rules));
  assert.ok(!/offer a transfer|I can transfer you to|connect you with Tania,?"/.test(rules), "no live-transfer wording left in Rachel's prompt");
  assert.ok(/NEVER transfer or connect them live/.test(CALL_BLOCKS.rachel[0]) && /MESSAGE FOR TANIA/.test(CALL_BLOCKS.rachel[0]));
  assert.ok(!/offer that too/.test(CALL_BLOCKS.rachel[0]));
  const rar = read("../../functions/rachel-after-call.mjs");
  assert.ok(/3b\. ASKED FOR TANIA = TAKE A MESSAGE, NEVER TRANSFER/.test(rar));
  assert.ok(rules.includes("Pacific, Central or Eastern"), "time-zone rule kept in her main script");
  assert.ok(rules.includes("Thank you for calling The WebSwan, this is Rachel Bennett. This call is being recorded. How may I assist you?"), "greeting unchanged in her main script");
  const vc = read("../../functions/voice-calls.mjs");
  assert.ok(/rachel: null,/.test(vc), "no transfer_to_number tool for inbound Rachel");
  assert.ok(!/rachel: \[\"headsUp\"|a === \"rachel\" \? \[[^\]]*headsUp/.test(vc), "no tell_tania_who tool for Rachel");
});

test("Rachel after-call email flags a taken message", () => {
  assert.equal(isTaniaMessage([], "MESSAGE FOR TANIA: Dr Lee, 555..."), true);
  assert.equal(isTaniaMessage([{ role: "assistant", text: "I've got that down. Tania will call you back." }], "x"), true);
  assert.equal(isTaniaMessage([{ role: "user", text: "Tell Tania will call you back" }], "Asked about pricing"), false);
});
