import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { jennaOfferTask, JENNA_OFFERS, JENNA_COMPLIANCE_TASK, JENNA_ATTORNEY_TASK, SENTINEL_DIY_TASK_EN, WSMN_SWANDESK_TASK_EN, JENNA_ATTORNEY_ADS_TASK } from "../dialer-plan.mjs";

test("Jenna offer menu: each choice maps to the right existing script, junk maps to nothing", () => {
  assert.deepEqual(Object.keys(JENNA_OFFERS), ["compliance", "sentinel_diy", "advertising_website", "swandesk_ai"]);
  const flat = (s) => s.replace(/\s+/g, " ");
  assert.ok(flat(jennaOfferTask("compliance", { kind: "doctor" }, "x")).includes("WEBSITE COMPLIANCE CALL TO A DOCTOR'S PRACTICE"));
  assert.ok(flat(jennaOfferTask("compliance", { kind: "attorney" }, "x")).includes("WEBSITE COMPLIANCE CALL TO A LAW FIRM"));
  assert.ok(flat(jennaOfferTask("sentinel_diy")).includes("SENTINEL DIY STARTER PITCH"));
  assert.ok(flat(jennaOfferTask("advertising_website")).includes("WEBSWAN MEDIA NETWORK CALL TO A LAW FIRM"));
  assert.ok(flat(jennaOfferTask("swandesk_ai")).includes("SWANDESK AI PITCH"));
  assert.ok(!/\{\{agentName\}\}|\{\{findings\}\}/.test(jennaOfferTask("sentinel_diy", {}, "none")), "placeholders filled");
  for (const bad of ["", "nope", "__proto__", "constructor", undefined]) assert.equal(jennaOfferTask(bad), "");
});

test("Jenna offer menu: wired into the start action and the live call form; dialer plan untouched", () => {
  const vc = fs.readFileSync(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
  assert.ok(vc.includes("jennaOfferTask(b.offer"));
  const vs = fs.readFileSync(new URL("../../../voice-studio/index.html", import.meta.url), "utf8");
  assert.ok(vs.includes("'lpOffer'") && vs.includes("offer: key === 'jenna' ? v.offer : ''"));
  const dp = fs.readFileSync(new URL("../dialer-plan.mjs", import.meta.url), "utf8");
  assert.ok(/if \(focus !== "compliance"\) return "";/.test(dp), "scheduled dialer is still compliance-only");
});
