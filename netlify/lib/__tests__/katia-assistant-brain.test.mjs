import test from "node:test";
import assert from "node:assert/strict";
import { KATIA_SYSTEM } from "../katia-assistant-brain.mjs";
import { TATIANA_SYSTEM, LEAD_FINDER_SYSTEM } from "../tatiana-assistant-brain.mjs";
import { EMAIL_CAMPAIGN_LESSONS, CONTACT_SEARCH, CONTACT_SEARCH_KATIA, CONTACT_SEARCH_TATIANA } from "../email-campaign-knowledge.mjs";

test("Katia knows who she works for, speaks three languages and never sends", () => {
  assert.match(KATIA_SYSTEM, /You are Katia, Franz Lambert II/); assert.match(KATIA_SYSTEM, /Express Capital Associates/);
  assert.match(KATIA_SYSTEM, /French, English and Spanish/);
  assert.match(KATIA_SYSTEM, /never send an email, a text or any message/);
  assert.match(KATIA_SYSTEM, /never make or answer phone calls/); assert.match(KATIA_SYSTEM, /cannot browse the web live/i);
});

test("she is standalone: no hand-off to Eva, Tatiana, Mariska or any calling agent, and no Perplexity or Claude", () => {
  for (const bad of [/\(\(ASK:/, /\(\(FIND:/, /\(\(REPORT:/, /\(\(NOTIFY:/, /Voice Studio/, /Dispatch/, /Perplexity/i, /Claude/]) assert.ok(!bad.test(KATIA_SYSTEM), "Katia's brain must not contain " + bad);
  for (const who of ["Eva", "Mariska", "Tatiana", "Jennifer", "Rachel", "Sebastien"]) assert.ok(!new RegExp("\\b" + who + "\\b").test(KATIA_SYSTEM), who + " is not part of Katia's world");
});

test("she is honest about what she does not know: the offer, rates, results, live web", () => {
  assert.match(KATIA_SYSTEM, /do not know what Express Capital Associates sells/);
  assert.match(KATIA_SYSTEM, /Never invent a result, a client, a testimonial, a rate or a promise/);
  assert.match(KATIA_SYSTEM, /never state rates, approvals, returns or guarantees yourself/);
  assert.match(KATIA_SYSTEM, /Never make up a lead, a name, a phone number or an email/);
});

test("the action lines she is taught match what the worker understands", () => {
  for (const a of ["((TASK:", "((LEAD:", "((DRAFT:", "((SEARCH:"]) assert.ok(KATIA_SYSTEM.includes(a), a);
  assert.match(KATIA_SYSTEM, /Owner or decision maker \(and title\) \| Business name \| Phone \| Email/);
  for (const p of ["linkedin", "facebook", "instagram", "alignable", "reddit", "google"]) assert.ok(KATIA_SYSTEM.toLowerCase().includes(p), p);
});

test("the campaign lessons are in Katia and in Tatiana, and the contact search is in Tatiana, her Lead Finder and Katia", () => {
  assert.ok(KATIA_SYSTEM.includes(EMAIL_CAMPAIGN_LESSONS)); assert.ok(TATIANA_SYSTEM.includes(EMAIL_CAMPAIGN_LESSONS));
  assert.ok(KATIA_SYSTEM.includes(CONTACT_SEARCH_KATIA)); assert.ok(TATIANA_SYSTEM.includes(CONTACT_SEARCH_TATIANA)); assert.ok(LEAD_FINDER_SYSTEM.includes(CONTACT_SEARCH));
  assert.ok(TATIANA_SYSTEM.includes("((FIND:") && TATIANA_SYSTEM.includes("((ASK: Eva |"), "Tatiana keeps her own hand-offs");
  assert.ok(!CONTACT_SEARCH_TATIANA.includes("((SEARCH:"), "Tatiana runs searches live, she does not use Katia's tap-to-search line");
});

test("the lessons teach the safe habits: no sending, one real finding, verified lists, the law, no promises", () => {
  assert.match(EMAIL_CAMPAIGN_LESSONS, /You never send/); assert.match(EMAIL_CAMPAIGN_LESSONS, /ONE real, specific thing|ONE REAL THING/);
  assert.match(EMAIL_CAMPAIGN_LESSONS, /UNVERIFIED GUESS/); assert.match(EMAIL_CAMPAIGN_LESSONS, /CAN-SPAM/); assert.match(EMAIL_CAMPAIGN_LESSONS, /never promise|Never promise/);
  assert.match(EMAIL_CAMPAIGN_LESSONS, /SPF, DKIM and DMARC/); assert.match(EMAIL_CAMPAIGN_LESSONS, /not legal advice/);
  assert.match(CONTACT_SEARCH, /ONLY if you read it on a page/); assert.match(CONTACT_SEARCH, /No logins/);
  assert.ok(!/\bfree\b/i.test(EMAIL_CAMPAIGN_LESSONS + CONTACT_SEARCH), "WebSwan wording rule: no 'free'");
});

test("balanced: every (( has a )), every === block is paired, no stray template text", () => {
  for (const [name, t] of [["katia", KATIA_SYSTEM], ["lessons", EMAIL_CAMPAIGN_LESSONS], ["search", CONTACT_SEARCH_KATIA]]) {
    assert.equal((t.match(/\(\(/g) || []).length, (t.match(/\)\)/g) || []).length, name + ": (( and ))");
    assert.ok(!/undefined|\[object|\$\{/.test(t), name + ": no template leftovers");
  }
  assert.equal((KATIA_SYSTEM.match(/===END===/g) || []).length, 2); assert.equal((KATIA_SYSTEM.match(/===DRAFT|===DOCUMENT/g) || []).length, 3);
});
