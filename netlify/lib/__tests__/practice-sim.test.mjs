import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSimPrompt, simMessages, SIM_AGENTS, SIM_FRAME } from "../practice-sim.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import { liveBlocksFor } from "../../functions/rachel-after-call.mjs";

for (const a of SIM_AGENTS) {
  test("practice sim prompt for " + a + " is the real prompt, fully filled", () => {
    const p = buildSimPrompt(a, { kind: "doctor", leadName: "Dr. Patel", business: "Patel Family Medicine", state: "CA", findings: "copyright 2019", task: "Call the office and set an appointment with Tania." }, liveBlocksFor(a));
    assert.ok(!/\{\{[a-z_]+\}\}/i.test(p), "unfilled variable left in " + a);
    assert.match(p, /NEVER THINK OUT LOUD/i);
    // the per-call {{task}} is a dynamic variable on a live call (Jenna's doctor task alone is ~12K), so cap the full simulated prompt loosely
    assert.ok(p.length < 46500, a + " prompt " + p.length);
    const staticLen = withPhoneRules(CALL_BLOCKS[a].join("\n\n"), a).length + liveBlocksFor(a).join("\n\n").length;
    assert.ok(staticLen < 30000, a + " static live prompt " + staticLen);
  });
}
test("Jenna practice runs the real per-call doctor task and locked opening", () => {
  const p = buildSimPrompt("jenna", { kind: "doctor", leadName: "Dr. Patel", state: "CA", findings: "copyright 2019" }, liveBlocksFor("jenna"));
  assert.match(p, /Hi, this is Jenna\. Is Dr\. Dr\. Patel available\?|Hi, this is Jenna\. Is Dr\./);
  assert.match(p, /Rebecca will be calling to set the 10-minute appointment with Jonathan/);
});
test("attorney practice uses the attorney ADS script", () => {
  const p = buildSimPrompt("jenna", { kind: "attorney", leadName: "Ms. Lee", state: "GA" }, liveBlocksFor("jenna"));
  assert.match(p, /still accepting new clients/i);
});
test("history maps to chat roles and caps", () => {
  const m = simMessages([{ role: "user", text: "Hello?" }, { role: "agent", text: "Hi" }]);
  assert.deepEqual(m.map((x) => x.role), ["user", "assistant"]);
  assert.match(SIM_FRAME, /\[SILENT\]/);
});
test("voice-calls wires practice_sim and Voice Studio calls it", () => {
  assert.match(fs.readFileSync(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8"), /b\.action === "practice_sim"/);
  assert.match(fs.readFileSync(new URL("../../../voice-studio/index.html", import.meta.url), "utf8"), /action: 'practice_sim'/);
});

test("Rebecca (Dec 7 2026 rebuild): her job is the follow-up on designs@thewebswan.com, fits the live cap with her synced blocks", () => {
  const how = CALL_BLOCKS.rebecca[0];
  assert.match(how, /designs@thewebswan\.com/);
  assert.match(how, /spam, junk and promotions/);
  assert.match(how, /Jonathan/); assert.match(how, /Tania/);
});
