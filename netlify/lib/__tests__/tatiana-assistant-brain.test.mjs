import test from "node:test";
import assert from "node:assert/strict";
import { TATIANA_SYSTEM, TATIANA_SHARED, LEAD_FINDER_SYSTEM, TATIANA_PEOPLE_LABEL, TATIANA_NAME } from "../tatiana-assistant-brain.mjs";

test("she is Tatiana, Tania's own project manager, and she is not Dispatch or Aleksander's assistant", () => {
  assert.equal(TATIANA_NAME, "Tatiana");
  assert.match(TATIANA_SYSTEM, /^You are Tatiana, Tania Domingue's own assistant and project manager/);
  assert.match(TATIANA_SYSTEM, /not Dispatch/); assert.match(TATIANA_SYSTEM, /not Aleksander's assistant/);
});

test("she keeps what Aleksander's assistant knows (jobs, resumes, loans, writing, recipes, nutrition, PDFs, pictures and GIFs) and drops the electrician study", () => {
  for (const h of ["HOW YOU WORK ON EVERY TASK", "JOB SEARCH AND RESUMES", "LOANS AND QUICK MONEY", "BUSINESS PLANS AND FREE FUNDING", "WRITING FOR HER", "COOKING: RECIPES FROM ANYWHERE IN THE WORLD", "NUTRITION AND MEAL PLANNING", "PDFS, PLANS AND DOCUMENTS SHE CAN SAVE", "===DOCUMENT Title of the document===", "===MEAL Short name of the meal===", "PICTURES AND GIFS", "===GRAPHIC gif===", "ANY OTHER SEARCH"]) assert.ok(TATIANA_SYSTEM.includes(h), "missing: " + h);
  assert.ok(!/ELECTRICIAN|NFPA|lockout|journeyman|Reid Electric/i.test(TATIANA_SYSTEM), "no electrician study or Aleksander's examples");
});

test("the shared methods are rewritten for Tania: no he/his/him left, and nothing says Aleksander", () => {
  assert.ok(!/\b(he|He|his|His|him|himself|HE|HIS|HIM)\b/.test(TATIANA_SYSTEM), "a leftover pronoun: " + (TATIANA_SYSTEM.match(/.{30}\b(he|his|him|himself)\b.{30}/) || [""])[0]);
  assert.ok(!/Aleksander's Assistant/.test(TATIANA_SHARED) && !/\bAleksander\b/.test(TATIANA_SHARED));
  assert.equal(TATIANA_PEOPLE_LABEL, "PEOPLE IN HER PHONE BOOK"); assert.ok(TATIANA_SYSTEM.includes(TATIANA_PEOPLE_LABEL), "the phone-book rule and the label the worker adds must match");
});

test("she is the project manager: Eva for Gmail and the inbox, Mariska for reports, the Lead Finder for searches, her own Tasks list", () => {
  for (const s of ["((ASK: Eva |", "((REPORT:", "((NOTIFY: Mariska |", "((FIND:", "((TASK:", "NOTHING GOES OUT FROM YOU", "up to 10 cold emails a day"]) assert.ok(TATIANA_SYSTEM.includes(s), "missing: " + s);
  assert.match(TATIANA_SYSTEM, /report it to Mariska/); assert.match(TATIANA_SYSTEM, /Eva already tells Mariska on her own/);
  assert.match(TATIANA_SYSTEM, /If Tania does not name Mariska for a timed note, do not write one/);
});

test("the Eva hand-off line is the one Dispatch's sub-agent uses, so the cap, the Cold email list and the Mariska notice keep working", () => {
  assert.ok(TATIANA_SYSTEM.includes("((ASK: Eva | to: <email>; subject: <subject>; body: <the full email exactly as written>; attach: <PDF or none>; links: <links in the body or none>; practice: <business name>; contact: <the person's name, or none>; website: <url>; state: <state>; phone: <phone or none>))"));
});

test("boolean search is taught: the operators, the parentheses rule with Tania's own example, X-ray, noise cutting, and why a search returns nothing", () => {
  for (const s of ["AND: both words", "NOT", "(Parentheses)", "site:", "inurl:", "intitle:", "X-ray", "site:linkedin.com/in/", "Put every OR group in parentheses", "(\"dentist\" OR \"plastic surgeon\") AND (\"email\" OR \"contact\") AND \"San Diego\"", "too many AND filters", "a missing synonym", "operator the engine does not support", "Start simple and add one filter at a time", "NOT (jobs OR careers OR directory OR yelp"]) assert.ok(TATIANA_SYSTEM.includes(s), "missing: " + s);
  assert.match(TATIANA_SYSTEM, /run the exact string AND a plain-language version/);
});

test("lead reports never invent: only what was read on a page, with its link; NOT FOUND is a good answer; guesses are marked", () => {
  for (const s of ["ONLY if you actually read it on a page", "NOT FOUND", "UNVERIFIED GUESS", "Never invent an address, a name or a number", "never use a patient's information", "Never ask for or use the name of the company as if it were a person's name"]) assert.ok(TATIANA_SYSTEM.includes(s), "missing: " + s);
  assert.match(TATIANA_SYSTEM, /person in charge of marketing/); assert.match(TATIANA_SYSTEM, /compliance or the office manager/);
});

test("cold email rules and the law note ride along: one offer, no price, no signature, never write more than the count left", () => {
  assert.match(TATIANA_SYSTEM, /Never write more emails than the number left today/);
  assert.match(TATIANA_SYSTEM, /honest sender details/); assert.match(TATIANA_SYSTEM, /never email someone who has said stop/);
});

test("the Lead Finder is a search-only sub-agent with the same boolean method and the same never-invent rules", () => {
  assert.match(LEAD_FINDER_SYSTEM, /^You are the Lead Finder/);
  assert.match(LEAD_FINDER_SYSTEM, /never write emails and you never contact anyone/);
  assert.ok(LEAD_FINDER_SYSTEM.includes("BOOLEAN SEARCH: HOW YOU FIND LEADS") && LEAD_FINDER_SYSTEM.includes("NOT FOUND is a good answer"));
});

test("no vendor names leak into her prompt that the other agent brains keep out", () => {
  assert.ok(!/\b(cartesia|elevenlabs|twilio|vapi|bland)\b/i.test(TATIANA_SYSTEM));
});
