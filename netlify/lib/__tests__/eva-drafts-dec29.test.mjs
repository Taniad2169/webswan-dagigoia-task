// Tania, Dec 29 2026: Eva on voice -- "TO EVA:" to herself, a draft claimed but never saved, designs@thewebswan not landing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeEmail, flagUnsavedDraftClaim, runActions } from "../agent-actions.mjs";
import { AGENTS } from "../team.mjs";

test("spoken and half-typed addresses become real ones", () => {
  assert.equal(normalizeEmail("designs@thewebswan"), "designs@thewebswan.com");
  assert.equal(normalizeEmail("designs at the webswan dot com"), "designs@thewebswan.com");
  assert.equal(normalizeEmail("Designs@TheWebSwan.com."), "designs@thewebswan.com");
  assert.equal(normalizeEmail("thewebswann@gmail"), "thewebswann@gmail.com");
  assert.equal(normalizeEmail("<patrick@example.org>"), "patrick@example.org");
  assert.equal(normalizeEmail("stopdoingnothing.com"), "stopdoingnothing.com"); // still not an address: still refused below
});

test("a draft claimed with no ✅ line gets flagged", () => {
  const fake = "Here's the reply.\n\n**No PDF attached** — it's a partnership reply. It'll wait in Drafts for you.";
  assert.match(flagUnsavedDraftClaim(fake), /no draft was actually saved/);
  assert.match(flagUnsavedDraftClaim("The Patrick reply is sitting in your Gmail Drafts."), /no draft was actually saved/);
  const real = "Done.\n\n✅ Draft saved in your Gmail, addressed to **a@b.com**: \"Hi\". It is in the Drafts folder of thewebswann@gmail.com.";
  assert.equal(flagUnsavedDraftClaim(real), real);
  assert.equal(flagUnsavedDraftClaim("Here is the text. Want me to save it?"), "Here is the text. Want me to save it?");
});

test("GMAIL draft to designs@thewebswan is saved as designs@thewebswan.com and says where it lives", async () => {
  const calls = [];
  const scriptCall = async (b) => { calls.push(b); return { ok: true, draftId: "r1" }; };
  const r = await runActions("eva", "Saving it.\n((GMAIL: draft | designs@thewebswan | My background | Hello Patrick))", { scriptCall, startJobs: async () => {} });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].to, "designs@thewebswan.com");
  assert.match(r.text, /✅ Draft saved/);
  assert.match(r.text, /Drafts folder of thewebswann@gmail\.com/);
  assert.match(r.text, /not in the designs@thewebswan\.com inbox/);
});

test("a bad address is still refused, nothing reaches Gmail", async () => {
  const calls = [];
  const r = await runActions("eva", "((GMAIL: draft | stopdoingnothing.com | Hi | Body))", { scriptCall: async (b) => { calls.push(b); return { ok: true }; }, startJobs: async () => {} });
  assert.equal(calls.length, 0);
  assert.match(r.text, /No draft saved/);
});

test("Eva knows she is Eva", () => {
  assert.match(AGENTS.eva.system, /YOU ARE EVA/);
  assert.match(AGENTS.eva.system, /never write \\"TO EVA:\\"|never write "TO EVA:"/);
});
