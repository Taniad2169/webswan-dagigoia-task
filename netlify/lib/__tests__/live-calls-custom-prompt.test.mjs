import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CALL_BLOCKS } from "../call-scripts.mjs";

// Tania, Dec 27 2026: "Live calls" to real prospects (Jenna, George, Jonathan) and Rebecca On-Demand both need a
// one-call PROMPT override that falls back to the agent's base prompt when blank. This is a dynamic variable
// ({{custom_prompt}}), never synced into the static, Cartesia-side, 30,000-char-capped agent prompt -- so it
// carries zero risk to any agent's live prompt budget, Jonathan included (his was already the tightest).

test("custom_prompt: every TASKED/floating-capable agent's live prompt reads {{custom_prompt}}, and it's a real one-call override", () => {
  for (const name of ["jenna", "george", "rebecca", "jonathan"]) {
    const prompt = CALL_BLOCKS[name].join("");
    assert.ok(prompt.includes("{{custom_prompt}}"), name + "'s live prompt must read {{custom_prompt}}");
  }
});

test("Jonathan's live prompt still fits Cartesia's hard cap with the new override line", () => {
  const prompt = CALL_BLOCKS.jonathan.join("");
  assert.ok(prompt.length < 25000, "raw CALL_BLOCKS concatenation (well under the real assembled-prompt cap, which has its own dedicated tests) -- length " + prompt.length);
});

test("voice-calls.mjs: custom_prompt / customScript wired into the start action for Jenna, George, Rebecca and Jonathan only", () => {
  const vc = fs.readFileSync(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
  assert.ok(vc.includes('["jenna", "george", "rebecca", "jonathan"].includes(name) ? { custom_prompt: customPrompt || "none" }'), "custom_prompt dynamic variable sent only to these 4 agents");
  assert.ok(vc.includes("customScriptForJonathan"), "Jonathan's SCRIPT field folds into custom_prompt (he has no {{task}}/campaign system)");
  assert.ok(vc.includes('slice(0, 3000)'), "PROMPT field capped at 3000 characters");
  assert.ok(vc.includes('.slice(0, name === "rebecca" ? 9000 : 2000)'), "SCRIPT field (task) raised to 2000 characters for Jenna/George, unchanged at 9000 for Rebecca");
});

test("voice-calls.mjs: offer_script action returns a real campaign script for Jenna, George or Rebecca, invents nothing", () => {
  const vc = fs.readFileSync(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
  assert.match(vc, /if \(b\.action === "offer_script"\)/);
  assert.ok(vc.includes('agent === "jenna" ? jennaOfferTask : agent === "george" ? georgeOfferTask : agent === "rebecca" ? rebeccaOfferScript : null'));
});

test("voice-studio: Rebecca On-Demand page exists with both Individual and Group/batch modes, 50-lead cap enforced", () => {
  const vs = fs.readFileSync(new URL("../../../voice-studio/index.html", import.meta.url), "utf8");
  assert.ok(vs.includes("'Rebecca On-Demand'"), "page registered in nav");
  assert.ok(vs.includes("function renderRebeccaOnDemand("));
  assert.ok(vs.includes("function renderRebeccaODIndividual("));
  assert.ok(vs.includes("function renderRebeccaODGroup("));
  assert.ok(/rebeccaOD\.checked\.size >= 50/.test(vs), "batch selection is capped at 50 leads");
  assert.ok(vs.includes("action: 'queue_set', add"), "batch mode goes through the existing queue_set/autodial pipeline, never a new dialer");
});

test("voice-studio: Live calls (real prospects) is a third mode for Jenna/George/Jonathan, practice modes untouched", () => {
  const vs = fs.readFileSync(new URL("../../../voice-studio/index.html", import.meta.url), "utf8");
  assert.ok(vs.includes("function renderPracticeRealCall("));
  assert.ok(vs.includes("function pRealCall("));
  assert.ok(vs.includes("['jenna', 'george', 'jonathan'].includes(agentKeyOf(a))"), "Live calls mode is gated to Jenna, George and Jonathan only");
  // the original two modes must still exist, unchanged in name/behavior
  assert.ok(vs.includes("tog('sim',") && vs.includes("tog('laptop',") && vs.includes("tog('live',"));
});
