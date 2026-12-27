// Dec 5 2026: regression tests for the CEO's Executive Directive campaign-gating rule -- Rebecca must never
// call without exactly one recognized, assigned campaign, and must never receive another campaign's script.
import test from "node:test";
import assert from "node:assert/strict";
import { CAMPAIGN_KEYS, campaignScriptFor, rebeccaCanDial, rebeccaCampaignGateApplies } from "../rebecca-campaigns.mjs";

test("campaignScriptFor: every one of the 6 approved campaign keys resolves to real content", () => {
  for (const k of CAMPAIGN_KEYS) {
    const r = campaignScriptFor(k);
    assert.equal(r.ok, true, `campaign "${k}" should resolve`);
    assert.ok(r.script && r.script.length > 100, `campaign "${k}" should have a real, non-trivial script`);
    assert.ok(r.label, `campaign "${k}" should have a human label`);
  }
});

test("campaignScriptFor: a missing campaign is refused, never a silent default", () => {
  assert.equal(campaignScriptFor("").ok, false);
  assert.equal(campaignScriptFor(null).ok, false);
  assert.equal(campaignScriptFor(undefined).ok, false);
});

test("campaignScriptFor: an unrecognized campaign name is refused, never guessed at", () => {
  const r = campaignScriptFor("retired_promo_special");
  assert.equal(r.ok, false);
  assert.match(r.reason, /unrecognized campaign/i);
});

test("campaignScriptFor: the two advertising branches (PPC vs non-PPC) are genuinely different scripts", () => {
  const ppc = campaignScriptFor("advertising_ppc"), nonppc = campaignScriptFor("advertising_nonppc");
  assert.notEqual(ppc.script, nonppc.script);
  assert.match(ppc.script, /Google/i);
});

test("campaignScriptFor: website-development is ONE script that branches internally for with/without an existing site (CEO Dec 5 2026 -- supersedes the old two-separate-variants requirement below)", () => {
  const noSite = campaignScriptFor("website_no_site"), outdated = campaignScriptFor("website_outdated");
  assert.equal(noSite.script, outdated.script, "both website_* keys are deliberately the same CEO-dictated script now, not two different ones");
  assert.match(noSite.script, /FOR A BUSINESS WITH AN EXISTING WEBSITE/);
  assert.match(noSite.script, /FOR A BUSINESS WITHOUT A WEBSITE/);
});

test("rebeccaCanDial: refuses to dial with no campaign assigned", () => {
  assert.equal(rebeccaCanDial("").ok, false);
  assert.equal(rebeccaCanDial(undefined).ok, false);
});

test("rebeccaCanDial: allows dialing once a real campaign is assigned", () => {
  for (const k of CAMPAIGN_KEYS) assert.equal(rebeccaCanDial(k).ok, true);
});

// Dec 6 2026: CEO's practice call hit "unrecognized campaign: practice call, not a lead" -- Voice Studio's
// Practice Call page sends the literal placeholder string 'Practice call (not a lead)' as the campaign, which
// (correctly) isn't a real campaign key, so the ordinary gate refuses it exactly as designed.
test("rebeccaCanDial: the practice-call placeholder string is, correctly, not a recognized campaign on its own", () => {
  const r = rebeccaCanDial("Practice call (not a lead)");
  assert.equal(r.ok, false);
  assert.match(r.reason, /unrecognized campaign/i);
});

test("rebeccaCampaignGateApplies: the gate applies to a real Rebecca call with no practice flag", () => {
  assert.equal(rebeccaCampaignGateApplies("rebecca", { campaign: "Practice call (not a lead)" }), true);
  assert.equal(rebeccaCampaignGateApplies("rebecca", {}), true);
});

test("rebeccaCampaignGateApplies: a declared practice call (practice: true) skips the gate for Rebecca", () => {
  assert.equal(rebeccaCampaignGateApplies("rebecca", { campaign: "Practice call (not a lead)", practice: true }), false);
});

test("rebeccaCampaignGateApplies: practice:true never exempts any OTHER agent from whatever their own rules are -- this gate only ever applied to rebecca in the first place", () => {
  assert.equal(rebeccaCampaignGateApplies("george", { practice: true }), false);
  assert.equal(rebeccaCampaignGateApplies("jenna", {}), false);
});

test("rebeccaCampaignGateApplies: a falsy/missing body never throws and never accidentally skips the gate", () => {
  assert.equal(rebeccaCampaignGateApplies("rebecca", undefined), true);
  assert.equal(rebeccaCampaignGateApplies("rebecca", null), true);
});

// Tania, Dec 7 2026: a free-form per-call brief (>= 10 chars) is accepted INSTEAD of a campaign -- without
// weakening the gate when neither is supplied.
import { rebeccaBriefOk, rebeccaCanDialWithBrief } from "../rebecca-campaigns.mjs";

test("rebeccaBriefOk: a real sentence passes, blanks and junk under 10 characters do not", () => {
  assert.equal(rebeccaBriefOk("Call Dr. Silva about the HIPAA audit"), true);
  assert.equal(rebeccaBriefOk("          "), false);
  assert.equal(rebeccaBriefOk("hi"), false);
  assert.equal(rebeccaBriefOk(undefined), false);
  assert.equal(rebeccaBriefOk(null), false);
});

test("rebeccaCanDialWithBrief: still refuses a call with neither a campaign nor a brief (gate not weakened)", () => {
  assert.equal(rebeccaCanDialWithBrief("", "").ok, false);
  assert.equal(rebeccaCanDialWithBrief(undefined, "short").ok, false);
  assert.equal(rebeccaCanDialWithBrief("Practice call (not a lead)", "").ok, false);
  assert.equal(rebeccaCanDialWithBrief("WorkPilot push (rebecca)", "").ok, false);
});

test("rebeccaCanDialWithBrief: a real brief alone, or a recognized campaign alone, or both, is allowed", () => {
  assert.equal(rebeccaCanDialWithBrief("", "Ask for Dr. Silva and book 10 minutes with Jonathan").ok, true);
  assert.equal(rebeccaCanDialWithBrief("WorkPilot push (rebecca)", "Ask for Dr. Silva and book 10 minutes with Jonathan").ok, true);
  for (const k of CAMPAIGN_KEYS) assert.equal(rebeccaCanDialWithBrief(k, "").ok, true);
  assert.equal(rebeccaCanDialWithBrief("swandesk", "extra notes from Tania here").ok, true);
});
