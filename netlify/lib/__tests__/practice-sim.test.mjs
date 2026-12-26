import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSimPrompt, simMessages, SIM_AGENTS, SIM_FRAME } from "../practice-sim.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import { liveBlocksFor } from "../../functions/rachel-after-call.mjs";
// Dec 12 2026: Jenna only calls Mon-Thu (dialer-plan's STANDING_PLAN_DAYS), so planTaskFor("jenna", ...) correctly
// returns "" on a Friday, Saturday or Sunday -- she has no focus those days. The tests below are about WHAT she
// says when she IS calling, not about which days she calls, so they pin the clock to a Wednesday. Without this
// they pass Mon-Thu and fail Fri-Sun; they were found red on Saturday Dec 12 2026 and the CODE was correct.
// Never "fix" this by loosening the assertion to tolerate an empty task -- an empty task is a real failure on a
// calling day, and that is what these must keep catching.
function onACallingDay(fn) {
  const Real = Date, pinned = new Real("2026-12-09T20:00:00Z").getTime(); // Wednesday, noon Pacific
  class Pinned extends Real {
    constructor(...a) { return a.length ? new Real(...a) : new Real(pinned); }
    static now() { return pinned; }
  }
  globalThis.Date = Pinned;
  try { return fn(); } finally { globalThis.Date = Real; }
}


for (const a of SIM_AGENTS) {
  test("practice sim prompt for " + a + " is the real prompt, fully filled", () => {
    const p = buildSimPrompt(a, { kind: "doctor", leadName: "Dr. Patel", business: "Patel Family Medicine", state: "CA", findings: "copyright 2019", task: "Call the office and set an appointment with Tania." }, liveBlocksFor(a));
    assert.ok(!/\{\{[a-z_]+\}\}/i.test(p), "unfilled variable left in " + a);
    assert.match(p, /NEVER THINK OUT LOUD/i);
    // the per-call {{task}} is a dynamic variable on a live call (Jenna's doctor task alone is ~12K), so cap the full simulated prompt loosely
    assert.ok(p.length < 48000, a + " prompt " + p.length);
    const staticLen = withPhoneRules(CALL_BLOCKS[a].join("\n\n"), a).length + liveBlocksFor(a).join("\n\n").length;
    assert.ok(staticLen < 30000, a + " static live prompt " + staticLen);
  });
}
test("Jenna practice runs the real per-call doctor task and locked opening", () => {
  const p = buildSimPrompt("jenna", { kind: "doctor", leadName: "Dr. Patel", state: "CA", findings: "copyright 2019" }, liveBlocksFor("jenna"));
  assert.match(p, /Hi, this is Jenna with WDS compliance\. Is Doctor|Hi, this is Jenna with WDS Compliance\. Is Dr\./i);
  assert.match(p, /Rebecca will be calling to set the 10-minute appointment with Jonathan/);
});
test("attorney practice uses the attorney ADS script", () => {
  const p = onACallingDay(() => buildSimPrompt("jenna", { kind: "attorney", leadName: "Ms. Lee", state: "GA" }, liveBlocksFor("jenna")));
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
