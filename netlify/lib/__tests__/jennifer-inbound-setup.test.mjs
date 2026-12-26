// Dec 22 2026, Dr. Darsine's SwanDesk trial: Jennifer (the client receptionist) answered a live call with silence, then
// "I need to load the office information first before responding to your call." Two causes lived in agent_setup:
//   1. Jennifer was not on the inbound-only list, so each "Update agents" run set her Cartesia initial_message to null
//      and made her wait for the caller to speak first.
//   2. get_office_info was described as "Load the office you are answering for...", and the model read that back to the caller.
// These checks keep both from coming back.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const src = await readFile(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
const lines = src.split("\n");

test("agent_setup treats Jennifer as inbound-only, so her greeting is never wiped", () => {
  const line = lines.find((l) => l.includes("const inboundOnly ="));
  assert.ok(line, "could not find the inboundOnly line in agent_setup");
  assert.ok(line.includes('base0 === "jennifer"'), "Jennifer must be on the inbound-only list");
  assert.ok(line.includes('base0 === "rachel"') && line.includes('base0 === "sebastien"'), "the other inbound agents must stay on it");
});

test("Cold-calling agents still get no initial message (only the inbound-only ones keep their greeting)", () => {
  const i = lines.findIndex((l) => l.includes("if (!inboundOnly) {"));
  assert.ok(i > 0, "the !inboundOnly block must still exist");
  assert.ok(lines.slice(i, i + 8).some((l) => l.includes("initial_message: null")), "outbound agents must still clear initial_message");
});

test("get_office_info is described as a silent lookup, not as something to announce", () => {
  const line = lines.find((l) => l.includes('name: "get_office_info"'));
  assert.ok(line, "could not find the get_office_info tool definition");
  assert.ok(!/Load the office/i.test(line), "must not start with the old 'Load the office...' wording the model read aloud");
  assert.match(line, /Silent background lookup/);
  assert.match(line, /Never tell the caller you are loading, checking, looking up or getting anything/);
  assert.match(line, /pre_tool_speech:\s*"off"/, "must still keep pre_tool_speech off");
});

// ---- Jennifer's prompt itself (Dec 22 2026): short inbound rules + her own clean script, no cold-caller or WebSwan-sales text ----
import { withPhoneRules } from "../phone-rules.mjs";
import { JENNIFER_BODY } from "../jennifer-receptionist.mjs";

test("Jennifer's assembled prompt is the short receptionist rules plus her own script, and well under the old 17,000 characters", () => {
  const out = withPhoneRules(JENNIFER_BODY, "jennifer");
  assert.ok(out.length < 13000, "assembled prompt should be far smaller than the old 17k: " + out.length);
  assert.ok(out.includes("You are Jennifer, the virtual receptionist for the offices that use SwanDesk AI"));
  assert.ok(out.includes("START OF EVERY CALL") && out.includes("EMERGENCY PROTOCOL"), "her own script must be in there");
});

test("Jennifer no longer carries any cold-caller or WebSwan-sales text", () => {
  const out = withPhoneRules(JENNIFER_BODY, "jennifer");
  for (const bad of [/TWO-MINUTE LIMIT/, /VOICEMAIL: HANG UP/, /316-248-6839/, /MANDATORY REGIONAL/, /EAST COAST/, /Tania/, /Moreau/, /WHO TANIA IS/, /address the report/, /One moment while I check/i, /\$299|\$499|\$399/]) {
    assert.ok(!bad.test(out), "must not contain " + bad);
  }
});

test("Jennifer is told never to announce a lookup, to answer right away, and not to send callers to the website", () => {
  const out = withPhoneRules(JENNIFER_BODY, "jennifer");
  assert.match(out, /NEVER THINK OUT LOUD, NEVER ANNOUNCE A LOOKUP/);
  assert.match(out, /never say "let me check," "one moment,"/);
  assert.match(out, /ANSWER RIGHT AWAY/);
  assert.match(out, /never send the caller to the website/i);
  assert.match(out, /answers ONLY calls that come in on a connected office's own line|You answer ONLY calls that come in on a connected office's own line/);
});

test("withPhoneRules for Jennifer is idempotent (running Update agents twice never doubles the rules)", () => {
  const once = withPhoneRules(JENNIFER_BODY, "jennifer");
  assert.equal(withPhoneRules(once, "jennifer"), once);
});

test("Other agents still get their own rules (Rachel inbound, George cold-caller)", () => {
  const rachel = withPhoneRules("Rachel's own script text. ".repeat(20), "rachel");
  assert.match(rachel, /Speak first, right away, with your greeting/);
  assert.ok(!/NEVER ANNOUNCE A LOOKUP/.test(rachel));
  const george = withPhoneRules("Monica's own script text. ".repeat(20), "monica"); // Dec 25 2026: George now gets the master-prompt compact rules
  assert.match(george, /TWO-MINUTE LIMIT/);
  assert.ok(!/NEVER ANNOUNCE A LOOKUP/.test(george));
});

test("Jennifer gives ONE fixed answer for anything she does not know, and never invents holiday dates (Dec 22 2026, Dr. Darsine's trial)", () => {
  const out = withPhoneRules(JENNIFER_BODY, "jennifer");
  const fixed = "I don't have that information. The office can confirm it for you: please call during regular office hours, or I can take your name and number so they can call you back.";
  assert.ok(out.split(fixed).length - 1 >= 2, "the exact fixed answer must appear in both her rules and her script");
  assert.match(out, /Holiday schedules and special closures work the same way/);
  assert.match(out, /never give a different answer to the same question/);
  assert.ok(!/The office will confirm that for you/.test(out), "the old, different wording must be gone so she cannot give two answers");
});

test("Update agents never touches Jennifer or SwanDesk's get_office_info tool (same name, same Cartesia account, different backend)", () => {
  const i = lines.findIndex((l) => l.includes("for (const d of defs) {"));
  assert.ok(i > 0, "could not find the tool loop in agent_setup");
  assert.ok(lines.slice(i, i + 8).some((l) => l.includes('d.key === "client"') && l.includes("continue")), "the client (get_office_info) tool must be skipped");
  const loop = lines.find((l) => l.includes("for (const a of AGENTS.flatMap"));
  assert.ok(loop && loop.includes('split("_")[0] !== "jennifer"'), "Jennifer must be excluded from the per-agent setup loop");
});
