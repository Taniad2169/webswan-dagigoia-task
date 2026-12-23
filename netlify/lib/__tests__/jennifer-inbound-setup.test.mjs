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
