import test from "node:test";
import assert from "node:assert/strict";
import { OUTREACH_INTEL_CORE, OUTREACH_INTEL_CORE_KATIA, OUTREACH_INTEL_FOR_SEBASTIEN, OUTREACH_INTEL_FOR_TATIANA, OUTREACH_INTEL_FOR_MARISKA, OUTREACH_INTEL_FOR_KATIA } from "../outreach-intel-knowledge.mjs";
import { TATIANA_SYSTEM } from "../tatiana-assistant-brain.mjs";
import { KATIA_SYSTEM } from "../katia-assistant-brain.mjs";
import { AGENTS } from "../team.mjs";
const count = (hay, needle) => hay.split(needle).length - 1;
const HEAD = "OUTREACH INTELLIGENCE (lessons from AuditPitch, Humantic AI, Crystal and Gumloop";

test("the outreach lessons are wired once into Sebastien, Mariska, Tatiana and Katia and into no other brain", () => {
  assert.equal(count(AGENTS.sebastien.system, HEAD), 1); assert.equal(count(AGENTS.mariska.system, HEAD), 1);
  assert.equal(count(TATIANA_SYSTEM, HEAD), 1); assert.equal(count(KATIA_SYSTEM, HEAD), 1);
  for (const [k, a] of Object.entries(AGENTS)) if (!["sebastien", "mariska"].includes(k)) assert.equal(count(a.system, HEAD), 0, k);
  assert.match(AGENTS.sebastien.system, /SEBASTIEN'S JOB WITH IT, TO DRAW THE EMAILS/); assert.ok(!AGENTS.mariska.system.includes("TO DRAW THE EMAILS"));
  assert.match(AGENTS.mariska.system, /MARISKA'S JOB WITH IT, THE PRE-CALL BRIEF/);
  assert.match(TATIANA_SYSTEM, /TATIANA'S JOB WITH IT, THE COLD EMAIL PIPELINE/); assert.match(KATIA_SYSTEM, /KATIA'S JOB WITH IT, COLD EMAILS FOR FRANZ/);
});

test("Katia's copy is standalone: no WebSwan agents, no WebSwan rules, no Tania, and the legal hand-off goes to Franz", () => {
  assert.ok(!/Jonathan|\bEva\b|Tania|WebSwan|complimentary|Sebastien|Mariska|Grace|WSMN/.test(OUTREACH_INTEL_FOR_KATIA), "a WebSwan reference leaked into Katia");
  assert.match(OUTREACH_INTEL_CORE_KATIA, /needs a lawyer's check by Franz/); assert.match(OUTREACH_INTEL_CORE, /goes to Jonathan for a quick legal check/);
  assert.match(OUTREACH_INTEL_FOR_KATIA, /the offer and the proof come from Franz and nobody else/);
  assert.match(OUTREACH_INTEL_FOR_KATIA, /never send/);
});

test("it stays honest about the five pages: no copied claims, no personality labels on real people, never says we send or track opens", () => {
  for (const s of ["never repeat their numbers", "Never assign a type, a trait or a personality to a real prospect", "never promise reply rates and never say we can see opens", "model guesses", "never build a file on a private person", "does not use it, so never say they do", "never quote its price as current"]) assert.ok(OUTREACH_INTEL_CORE.includes(s) || OUTREACH_INTEL_CORE.replace(/\s+/g, " ").includes(s), s);
  assert.ok(!/\b(109|36|3-5x|93)%?/.test(OUTREACH_INTEL_CORE), "no copied statistics");
  assert.ok(!/\$\d/.test(OUTREACH_INTEL_CORE), "no dollar amounts");
  assert.ok(!/[\w.-]+@[\w.-]+\.\w+/.test(OUTREACH_INTEL_CORE));
  assert.match(OUTREACH_INTEL_CORE, /missing comma between two offers/);
});

test("the WebSwan rules ride with Sebastien, Tatiana and Mariska, and the draft-only rule is in all four", () => {
  for (const t of [OUTREACH_INTEL_FOR_SEBASTIEN, OUTREACH_INTEL_FOR_TATIANA, OUTREACH_INTEL_FOR_MARISKA]) { assert.match(t, /say "complimentary", never "free"/); assert.match(t, /informational, not legal advice/); }
  assert.match(OUTREACH_INTEL_FOR_SEBASTIEN, /Hand the finished email to Eva to save as a Gmail draft; Tania reads and sends/);
  assert.match(OUTREACH_INTEL_FOR_SEBASTIEN, /Never say the email was sent/);
  assert.match(OUTREACH_INTEL_FOR_TATIANA, /Draft only; Eva saves the draft and Tania sends/); assert.match(OUTREACH_INTEL_FOR_TATIANA, /10-emails-a-day limit/);
  assert.match(OUTREACH_INTEL_FOR_TATIANA, /you cannot see opens/);
  assert.match(OUTREACH_INTEL_FOR_MARISKA, /Never write a personality label for a lead/);
  assert.ok(!/\b(he|He|his|His|him|himself|HE|HIS|HIM)\b/.test(OUTREACH_INTEL_FOR_TATIANA), "Tatiana's brain forbids male pronouns");
});

test("sizes stay sensible", () => {
  assert.ok(OUTREACH_INTEL_FOR_SEBASTIEN.length < 6200, "sebastien " + OUTREACH_INTEL_FOR_SEBASTIEN.length);
  for (const t of [OUTREACH_INTEL_FOR_TATIANA, OUTREACH_INTEL_FOR_MARISKA, OUTREACH_INTEL_FOR_KATIA]) assert.ok(t.length < 7600, "len " + t.length);
});

test("the Stan-style lead card rides with Tatiana, Sebastien, Katia and the Lead Finder, never invents years in business, and keeps Katia clean", async () => {
  const { LEAD_CARD } = await import("../outreach-intel-knowledge.mjs");
  const { LEAD_FINDER_SYSTEM } = await import("../tatiana-assistant-brain.mjs");
  for (const t of [OUTREACH_INTEL_FOR_TATIANA, OUTREACH_INTEL_FOR_SEBASTIEN, OUTREACH_INTEL_FOR_KATIA, LEAD_FINDER_SYSTEM]) assert.ok(t.includes(LEAD_CARD), "card missing");
  assert.match(LEAD_CARD, /years in business, only when a page says so/); assert.match(LEAD_CARD, /never guessed from how old the website looks/);
  assert.match(LEAD_CARD, /only as printed on their own About, Team or Contact page/); assert.match(LEAD_CARD, /NOT FOUND/);
  assert.ok(!/\b(he|He|his|His|him|himself)\b/.test(LEAD_CARD), "no male pronouns: Tatiana carries it");
  assert.ok(!/Jonathan|\bEva\b|Tania|WebSwan|complimentary|Sebastien|Mariska|Grace|WSMN/.test(LEAD_CARD), "the card must stay neutral so Katia can carry it");
});
