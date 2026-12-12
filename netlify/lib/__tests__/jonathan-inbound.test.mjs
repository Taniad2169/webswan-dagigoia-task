import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CALL_BLOCKS, HOW_START, SCRIPT_START, REB_START } from "../call-scripts.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { validateAssembledPrompt } from "../prompt-safeguards.mjs";
import { stateComplianceFacts } from "../state-compliance-facts.mjs";

const raw = CALL_BLOCKS.jonathanin.join("\n\n");
const full = withPhoneRules(raw, "jonathanin");

test("Jonathan's INBOUND agent is separate from his outbound one and fits Cartesia's limits", () => {
  assert.ok(CALL_BLOCKS.jonathanin && CALL_BLOCKS.jonathan && CALL_BLOCKS.jonathanin !== CALL_BLOCKS.jonathan);
  const v = validateAssembledPrompt(full, { agentKey: "jonathanin" });
  assert.equal(v.ok, true); assert.equal(v.overTarget, false, v.reason);
  const [how, script, reb] = CALL_BLOCKS.jonathanin;
  assert.ok(how.startsWith(HOW_START) && script.startsWith(SCRIPT_START) && reb.startsWith(REB_START));
  // outbound prompt untouched by this work: still fits, still his outbound flow
  assert.ok(CALL_BLOCKS.jonathan.join("\n\n").includes("MUST-SAY FLOW"));
  assert.ok(!raw.includes("MUST-SAY FLOW"), "no outbound flow on the inbound line");
  assert.ok(!CALL_BLOCKS.jonathanin[1].includes("{{") && !CALL_BLOCKS.jonathanin[2].includes("{{"), "his own script and rebuttals use no lead variables (the shared HOW_PARTS note is the same one Rachel's inbound prompt carries)");
});

test("he answers as Tania's private line: speaks first, greets Tania, introduces himself to the prospect, ends on her thank-you", () => {
  assert.match(full, /"Hi Tania, how are you\?"/);
  assert.match(full, /this is Jonathan, the Compliance Intelligence Director at WebSwan/);
  assert.match(full, /"You're welcome, Tania, any time\."/);
  assert.match(full, /It was nice talking to you, Doctor \[name\], and a pleasure to help\./);
  assert.match(full, /Speak first, right away/i); // the inbound phone rules, not the outbound wait-for-them rules
  assert.ok(!/Jonathanin/.test(full), "he never introduces himself as 'Jonathanin'");
  assert.match(full, /Jonathan McIntosh/);
  assert.match(full, /"Hello, this is Jonathan at WebSwan\."/); // Dec 11: the 229 line is public too -- one opening for both callers
  assert.match(full, /IF THE PERSON IS NOT TANIA[^\n]*never quote a price/); // a prospect is welcomed as Jonathan McIntosh, never given a price
  assert.match(full, /on her calls you are simply "Jonathan", no last name/);
});

test("both mandatory analogies, HIPAA with the BAA, and the penalty figures come from the real sourced data", () => {
  assert.match(full, /does your office have a wheelchair ramp/);
  assert.match(full, /social security number written on the back of your T-shirt/);
  assert.match(full, /Business Associate Agreement/);
  assert.match(full, /\$145 up to \$73,011 per violation, with a yearly cap of \$2,190,294/);
  for (const c of ["NY", "CA", "FL", "NJ", "IL", "TX", "PA", "GA", "MA", "VA"]) {
    const f = stateComplianceFacts(c);
    assert.ok(full.includes(f.lawsuitNote) && full.includes(f.penaltyNote), c + " facts are in his prompt exactly as sourced");
  }
  assert.match(full, /Never round, never add a percentage/);
});

test("'what should they search for?': short phrases to type, never a web address", () => {
  assert.match(full, /JONATHAN, WHAT SHOULD THEY SEARCH FOR ONLINE/);
  for (const phrase of ["attorney general privacy law penalties", "website accessibility lawsuit", "HIPAA civil penalties HHS", "cookie consent law"]) assert.ok(full.includes(phrase), phrase);
  assert.match(full, /never give a web address/);
  assert.match(full, /ends in dot gov/);
});

test("wiring: his inbound agent exists, has no booking tools, and uses the inbound rules", () => {
  const vc = fs.readFileSync(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
  assert.match(vc, /const AGENTS = \[[^\]]*"jonathanin"\]/);
  assert.match(vc, /a === "jonathanin" \? \[\]/);
  assert.match(vc, /name === "jonathanin" && CALL_BLOCKS\.jonathanin/);
  assert.match(vc, /config\.tools = \[\]/);
  const pr = fs.readFileSync(new URL("../phone-rules.mjs", import.meta.url), "utf8");
  assert.match(pr, /agent === "jonathanin"\) \? INBOUND_RULES/);
  // outbound Jonathan keeps the outbound rules
  const outb = withPhoneRules(CALL_BLOCKS.jonathan.join("\n\n"), "jonathan");
  assert.ok(!/Speak first, right away, with your greeting/.test(outb));
});

test("he can say how WebSwan helps, hands cost to Tania, and uses whatever state Tania names", () => {
  assert.match(full, /Tania is our founder, a certified web developer who specializes in website compliance solutions that help prevent lawsuits and state penalties/);
  assert.match(full, /"Tania can answer that for you\."/);
  assert.match(full, /never quote a price or negotiate/i);
  assert.match(full, /THE STATE IS WHATEVER TANIA TELLS YOU/);
  assert.match(full, /any state, not only New York/);
  assert.ok(!/Tania can walk you through exactly that/.test(full), "old hand-off wording is gone");
});
