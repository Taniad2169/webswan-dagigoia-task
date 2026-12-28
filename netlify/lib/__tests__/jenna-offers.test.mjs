import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { jennaOfferTask, georgeOfferTask, rebeccaOfferScript, JENNA_OFFERS, JENNA_COMPLIANCE_TASK, JENNA_ATTORNEY_TASK, SENTINEL_DIY_TASK_EN, JENNA_ATTORNEY_ADS_TASK, JENNA_DOCTOR_ADS_TASK, JENNA_SWANDESK_AI_TASK } from "../dialer-plan.mjs";

test("Jenna offer menu: each choice maps to the right existing script, junk maps to nothing", () => {
  // Dec 27 2026: Rosie (content & social) and Grace (nonprofit funding guide) added as two new selectable
  // campaigns -- their products, not new callers (Rosie and Grace themselves never place calls).
  assert.deepEqual(Object.keys(JENNA_OFFERS), ["compliance", "sentinel_diy", "advertising_website", "swandesk_ai", "rosie", "grace"]);
  const flat = (s) => s.replace(/\s+/g, " ");
  assert.ok(flat(jennaOfferTask("compliance", { kind: "doctor" }, "x")).includes("WEBSITE COMPLIANCE CALL TO A DOCTOR'S PRACTICE"));
  assert.ok(flat(jennaOfferTask("compliance", { kind: "attorney" }, "x")).includes("WEBSITE COMPLIANCE CALL TO A LAW FIRM"));
  assert.ok(flat(jennaOfferTask("sentinel_diy")).includes("SENTINEL DIY STARTER PITCH"));
  // Tania, Dec 27 2026: WSMN advertising now has a doctor and an attorney variant (her own new script covers
  // "the doctor/attorney" generically) -- never mixed with compliance or SwanDesk AI pricing anymore.
  assert.ok(flat(jennaOfferTask("advertising_website")).includes("WEBSWAN MEDIA NETWORK (WSMN) ADVERTISING CALL"), "no lead -> doctor default, still the WSMN-only script");
  assert.ok(flat(jennaOfferTask("advertising_website", { kind: "attorney" })).includes('Is the attorney available?'));
  assert.ok(flat(jennaOfferTask("advertising_website", { kind: "doctor" })).includes('Is the doctor available?'));
  assert.ok(flat(jennaOfferTask("swandesk_ai")).includes("SWANDESK AI PITCH"));
  // The old mixed WSMN script quoted an $899/$1,798 website-redesign price (compliance-flavored); that number
  // must be gone now that compliance and WSMN are separate scripts (CALLBACK_POLICY's own policy text, which
  // mentions ADA/HIPAA only to describe the compliance CATEGORY in general, is appended to every agent's every
  // call and is not part of what Jenna is actually instructed to say here).
  // Dec 27 2026: 899 dollars one-time is now the REAL, intentional standalone-website price (not the old
  // mixed compliance-redesign number); 1,798 (that old combined figure) must still be gone.
  assert.ok(jennaOfferTask("advertising_website").includes("899 dollars one-time"), "standalone website product is priced");
  assert.ok(!/1,798/.test(jennaOfferTask("advertising_website")), "WSMN call no longer quotes the old mixed compliance-redesign price");
  assert.ok(!/289 dollars/.test(jennaOfferTask("swandesk_ai")), "SwanDesk AI call never quotes WSMN's $289/year price");
  assert.ok(!/\{\{agentName\}\}|\{\{findings\}\}/.test(jennaOfferTask("sentinel_diy", {}, "none")), "placeholders filled");
  // Dec 27 2026: new Rosie and Grace campaign scripts, real product/pricing only, never invented. Rosie: SwanDesk
  // AI's $349/mo seat or thewebswan.com/diy pay-as-you-go, never promises video generation. Grace: free readiness
  // check plus the flat $99 one-time Starter Review, never a percentage of funds raised.
  assert.ok(flat(jennaOfferTask("rosie")).includes("349") && /SwanDesk AI/.test(jennaOfferTask("rosie")), "Rosie uses her real SwanDesk AI seat price");
  assert.ok(/never generates? video/i.test(jennaOfferTask("rosie")), "explicitly tells Rosie never to promise she generates video herself");
  assert.ok(flat(jennaOfferTask("grace")).includes("99 dollars") && /nonprofit/i.test(jennaOfferTask("grace")), "Grace uses her real flat $99 Starter Review price");
  assert.ok(!/percent(age)? of (what|funds)/i.test(jennaOfferTask("grace")), "never promises Grace a percentage of funds raised");
  for (const bad of ["", "nope", "__proto__", "constructor", undefined]) assert.equal(jennaOfferTask(bad), "");
});

test("George and Rebecca share Jenna's same 6-campaign dispatch (Dec 27 2026 extension)", () => {
  // George: same mechanism as Jenna (his master prompt already reads {{call_mode}}/{{task}}), {{agentName}} ->
  // "George". Compliance has no attorney-specific George variant yet (flagged, not invented) -- always the
  // doctor-oriented script regardless of practice type.
  for (const key of Object.keys(JENNA_OFFERS)) assert.notEqual(georgeOfferTask(key), "", key);
  assert.ok(georgeOfferTask("advertising_website").includes('"Hi, this is George with WebSwan Media Network."'));
  assert.ok(!/\{\{agentName\}\}/.test(georgeOfferTask("rosie")));
  for (const bad of ["", "nope", "__proto__"]) assert.equal(georgeOfferTask(bad), "");
  // Rebecca: additive-only, her own existing CAMPAIGN_KEYS/campaignScriptFor gate and live batch-dialer flow are
  // untouched -- this is only a script-prefill convenience for her new on-demand page, routed through her
  // existing, already-safe rbBrief/task free-form-brief channel, never a new gate.
  for (const key of Object.keys(JENNA_OFFERS)) assert.notEqual(rebeccaOfferScript(key), "", key);
  assert.ok(rebeccaOfferScript("advertising_website").includes('"Hi, this is Rebecca with WebSwan Media Network."'));
  for (const bad of ["", "nope", "__proto__"]) assert.equal(rebeccaOfferScript(bad), "");
});

test("Jenna offer menu: wired into the start action and the live call form; dialer plan untouched", () => {
  const vc = fs.readFileSync(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
  // Dec 27 2026: generalized from Jenna-only to Jenna-or-George (offerTaskFor), same underlying functions.
  assert.ok(vc.includes("name === \"jenna\" ? jennaOfferTask : name === \"george\" ? georgeOfferTask"));
  const dp = fs.readFileSync(new URL("../dialer-plan.mjs", import.meta.url), "utf8");
  assert.ok(/if \(focus !== "compliance"\) return "";/.test(dp), "scheduled dialer is still compliance-only");
});

test("Jenna's windows (Tania, Dec 9 2026): doctors only in BOTH windows while attorneys are paused, West Coast never before 10 AM Pacific", async () => {
  const { jennaLeadFitsNow, leadIsLegal } = await import("../dialer-plan.mjs");
  const doc = { business: "Adventure Dental", state: "NY" }, law = { business: "Law Firm of George", state: "NY" }, caDoc = { business: "Bay Family Medicine", state: "CA" }, caLaw = { business: "Smith Law Group", state: "CA" };
  assert.ok(!leadIsLegal(doc) && leadIsLegal(law));
  assert.ok(jennaLeadFitsNow(doc, 0, 8 * 60) && !jennaLeadFitsNow(law, 0, 8 * 60));
  assert.ok(!jennaLeadFitsNow(law, 1, 12 * 60) && jennaLeadFitsNow(doc, 1, 12 * 60), "second window is doctors now; attorneys are paused until further notice");
  assert.ok(!jennaLeadFitsNow(caDoc, 0, 7 * 60) && !jennaLeadFitsNow(caDoc, 0, 9 * 60 + 59) && jennaLeadFitsNow(caDoc, 0, 10 * 60));
  assert.ok(!jennaLeadFitsNow(caLaw, 1, 11 * 60 + 30) && !jennaLeadFitsNow(caLaw, 0, 8 * 60), "no attorney in either window");
  assert.ok(jennaLeadFitsNow(caDoc, 1, 11 * 60 + 30));
  assert.ok(fs.readFileSync(new URL("../../functions/voice-autodial.mjs", import.meta.url), "utf8").includes("jennaLeadFitsNow(lead"));
});
