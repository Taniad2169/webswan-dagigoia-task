// Tania, Dec 29 2026: StopDoingNothing Media (Patrick) studied and trained into the right brains, and kept OUT of the live calling agents.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../team.mjs";
import { TATIANA_SYSTEM } from "../tatiana-assistant-brain.mjs";
import { ALEK_ASSISTANT_SYSTEM } from "../alek-assistant-brain.mjs";
import { SDN_CORE, SDN_FOR_ALEKSANDRA, SDN_FOR_TATIANA } from "../stopdoingnothing-knowledge.mjs";

const HAS = /STOPDOINGNOTHING MEDIA/;

test("strategy, email, marketing, sites and outreach agents carry the study", () => {
  for (const k of ["eva", "gips", "mariska", "claude", "dispatch"]) assert.match(AGENTS[k].system, HAS, k);
  if (AGENTS.campaign) assert.match(AGENTS.campaign.system, HAS, "campaign");
  assert.match(AGENTS.mitsouko.system, /STOPDOINGNOTHING STUDY \(Mitsouko/);
  assert.match(AGENTS.clara.system, /STOPDOINGNOTHING STUDY \(Clara/);
});

test("Tatiana (Tania's assistant) gets the full study; Aleksandra gets only the general lessons", () => {
  assert.match(TATIANA_SYSTEM, HAS);
  assert.match(SDN_FOR_TATIANA, /vendor, not an investor/);
  assert.doesNotMatch(ALEK_ASSISTANT_SYSTEM, HAS); // her prompt gets the short version in the background worker
  assert.doesNotMatch(TATIANA_SYSTEM, /SMALL-BUSINESS CASE STUDY YOU KNOW/); // Aleksandra's slice must not leak into Tatiana
  assert.match(SDN_FOR_ALEKSANDRA, /white-label offer/);
});

test("the live calling agents get nothing, so calls are not slowed or confused", () => {
  for (const k of ["monica", "george", "rebecca", "rachel", "jenna", "linda", "sebastien", "sdr", "alek"]) if (AGENTS[k]) assert.doesNotMatch(AGENTS[k].system, HAS, k);
});

test("the study says what Patrick actually wants and does not invent numbers", () => {
  assert.match(SDN_CORE, /subcontractor/);
  assert.match(SDN_CORE, /NOT STATED anywhere: the partner rates in dollars/);
  assert.match(SDN_CORE, /not an investor/);
  assert.doesNotMatch(SDN_CORE, /@[a-z0-9-]+\.(com|org|net)/i); // no email addresses in a brain
});
