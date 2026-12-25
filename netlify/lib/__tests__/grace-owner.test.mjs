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
