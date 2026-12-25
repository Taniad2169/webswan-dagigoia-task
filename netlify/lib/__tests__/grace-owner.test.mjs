import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { GRACE_OWNER_MODE } from "../grace-owner.mjs";

const builder = fs.readFileSync(new URL("../../functions/grace-builder.mjs", import.meta.url), "utf8");
const page = fs.readFileSync(new URL("../../../team/grace.html", import.meta.url), "utf8");

test("founder mode asks for the full report layout and what we need from the client", () => {
  for (const s of ["CLIENT REPORT", "FOUND, MISSING or COULD NOT SEE", "PRIORITY FIXES", "WHAT WE NEED FROM THE CLIENT", "WORK ORDER", "EIN", "never send passwords"]) assert.ok(GRACE_OWNER_MODE.includes(s), s);
  assert.match(GRACE_OWNER_MODE, /without access they have given us/i);
  assert.match(GRACE_OWNER_MODE, /No funding is promised/i);
  assert.match(GRACE_OWNER_MODE, /Plain text only/i);
});

test("founder mode is added only when the chat is from the signed-in owner, and her words are not logged as visitor traffic", () => {
  assert.match(builder, /\(founder \? "\\n\\n" \+ GRACE_OWNER_MODE : ""\)/);
  assert.match(builder, /if \(!founder\) \{ try \{ await logVisitorMessage/);
});

test("the private page is owner-only, noindex, and has mic, read aloud and copy", () => {
  assert.match(page, /noindex, nofollow/);
  assert.match(page, /OWNERS = \["thewebswann@gmail\.com", "taniadomingue373@gmail\.com"\]/);
  assert.match(page, /Authorization: "Bearer " \+ tok/);
  for (const s of ["SpeechRecognition", "speechSynthesis", "navigator.clipboard.writeText", "Work order for Claude", "What I need from the client"]) assert.ok(page.includes(s), s);
});

import { GRACE_QA } from "../grace-qa-knowledge.mjs";
import { GRACE_SYSTEM } from "../grace-brain.mjs";
import { gatherData } from "../../functions/grace-builder.mjs";

test("Grace answers the EIN, credit, grant and loan questions correctly and checks a source first", () => {
  assert.ok(GRACE_SYSTEM.includes(GRACE_QA));
  assert.match(GRACE_QA, /501\(c\)\(3\) NONPROFIT: its EIN is already public/);
  assert.match(GRACE_QA, /FOR-PROFIT business or sole proprietor[\s\S]*do not post it on the website/i);
  assert.match(GRACE_QA, /NEVER put a Social Security number/);
  assert.match(GRACE_QA, /IRS Tax Exempt Organization Search/);
  assert.match(GRACE_QA, /PAYDEX/);
  assert.match(GRACE_QA, /personal guarantee/i);
  assert.match(GRACE_QA, /A real grant never charges you/);
  assert.match(GRACE_QA, /VERIFY-FIRST RULE/);
  assert.match(GRACE_QA, /Never guess an EIN/);
});

test("questions about EINs, grants, loans, credit and 501(c)(3) status make Grace look it up first", async () => {
  const asked = [];
  const deps = { readPage: async () => ({ title: "", text: "" }), researchWeb: async (q) => { asked.push(q); return "IRS page text"; } };
  for (const q of ["Can I put my EIN on my website?", "Is this charity a 501(c)(3)?", "What is the SBA 7(a) interest rate?", "business credit vs personal credit score", "Is there a deadline for this grant?"]) {
    const out = await gatherData(q, deps);
    assert.match(out, /SEARCH DATA/, q);
  }
  assert.equal(asked.length, 5);
  assert.equal(await gatherData("hello, thank you", deps), "");
});
