// Tania, Dec 25 2026: master prompts for Jenna, Rebecca and George -- "no duplicates... prompt and script very clean,
// not confusing." Builds each assembled live prompt exactly as the sync and the Brain Room rebuild do.
import test from "node:test";
import assert from "node:assert/strict";
import { CALL_BLOCKS, restructure, GEORGE_SPANISH_SCRIPT } from "../call-scripts.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { liveBlocksFor } from "../../functions/rachel-after-call.mjs";
import { planTaskFor, leadIsNonprofit, JENNA_NONPROFIT_TASK } from "../dialer-plan.mjs";

const assembled = (k) => withPhoneRules(CALL_BLOCKS[k].join("\n\n") + "\n\n" + liveBlocksFor(k).join("\n\n"), k);

for (const k of ["jenna", "rebecca", "george"]) {
  test(`${k}: assembled live prompt is under the 24,000 target and every block appears exactly once`, () => {
    const p = assembled(k);
    assert.ok(p.length < 24000, k + " is " + p.length);
    const heads = p.match(/^### (?!END ).+$/gm) || [];
    assert.equal(new Set(heads).size, heads.length, k + " has a duplicated block: " + heads.join(" | "));
    for (const gone of ["AI QUESTION RULE", "CALL MANNERS", "MUST-SAY GREETING AND CLOSING", "COMPLIANCE CLOSING", "COMPLIANCE OPENING", "LANGUAGE LOCK"]) assert.ok(!p.includes("### " + gone), k + " still carries " + gone);
  });
  test(`${k}: one AI answer (Tania's exact words), one closing line, no retired regional script`, () => {
    const p = assembled(k);
    assert.equal(p.split("I'm a trained AI assistant with WebSwan, developed by a certified web and software developer.").length - 1, 1);
    assert.ok(p.includes("No, I'm not human. I'm a trained AI assistant. Would you prefer to speak with a human?"));
    assert.ok(!/Yes, I am a trained AI/.test(p), "old AI answer gone");
    assert.ok(!/on a recording call/.test(p) && !/EAST COAST DIRECTNESS/.test(p), "old regional scripts gone");
    assert.ok(p.includes("Goodbye, have a nice rest of your day."));
  });
}

test("Jenna keeps healthcare and nonprofit as two tracks; nonprofit leads get Track B, never the doctor script", () => {
  const [how, script, reb] = CALL_BLOCKS.jenna;
  assert.match(how, /TRACK A -- HEALTHCARE/); assert.match(how, /TRACK B -- NONPROFIT/);
  assert.match(how, /501\(c\)\(3\) verification and donation readiness are separate checks/);
  assert.match(script, /TRACK A[\s\S]*TRACK B/); assert.match(reb, /TRACK A[\s\S]*TRACK B/);
  assert.equal(leadIsNonprofit({ business: "Hope Community Food Bank" }), true);
  assert.equal(leadIsNonprofit({ business: "Smith Family Dental" }), false);
  assert.equal(leadIsNonprofit({ business: "Grace Church", vertical: "doctor" }), false, "an explicit tag wins");
  assert.ok(JENNA_NONPROFIT_TASK.includes("Track B") && !/HIPAA audit/.test(JENNA_NONPROFIT_TASK));
});

test("George runs his master script (no compliance brief), bilingual, with Tania's three offers and prices", () => {
  assert.equal(planTaskFor("george", { business: "Lopez Law Firm" }, ""), "");
  const [how, script] = CALL_BLOCKS.george;
  for (const t of ["SwanDesk AI", "Sentinel", "video marketing", "698 dollars", "complimentary seven-day trial"]) assert.ok((how + script).includes(t), t);
  assert.ok(!/HIPAA/.test(how + script), "George no longer pitches HIPAA");
  assert.match(GEORGE_SPANISH_SCRIPT, /Hola, habla George, de WSMN/);
});

test("restructure removes duplicated and unterminated managed blocks and is idempotent", () => {
  const R = "### REBUTTALS (WebSwan)";
  const live = "### PHONE MENU, HUMAN AND VOICEMAIL RULES (WebSwan)\nx\n### END PHONE RULES\n\n### HOW TO RUN YOUR CALL (WebSwan)\nold\n### END HOW TO RUN YOUR CALL\n\n" + R + "\nold one\n\n" + R + "\nold two\n";
  const out = restructure(live, "rebecca");
  assert.equal((out.match(/### REBUTTALS \(WebSwan\)/g) || []).length, 1);
  assert.equal((out.match(/### END REBUTTALS/g) || []).length, 1);
  assert.ok(!out.includes("old one") && !out.includes("old two"));
  assert.equal(restructure(out, "rebecca"), out);
});
