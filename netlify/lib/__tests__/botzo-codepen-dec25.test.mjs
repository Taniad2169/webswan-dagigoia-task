import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { AGENTS } from "../team.mjs";
import { BOTZO_KNOWLEDGE, CODEPEN_KNOWLEDGE } from "../ai-visual-tools-knowledge.mjs";

test("Botzo knowledge goes to the strategy, research and outreach agents only", () => {
  for (const k of ["claude", "dispatch", "mariska", "sebastien", "mitsouko"]) assert.ok(AGENTS[k].system.includes(BOTZO_KNOWLEDGE), k);
  for (const k of ["jenna", "rebecca", "george", "rachel"]) if (AGENTS[k]) assert.ok(!AGENTS[k].system.includes("BOTZO"), k);
  assert.match(BOTZO_KNOWLEDGE, /opt-in/); assert.match(BOTZO_KNOWLEDGE, /Never say WebSwan partners with/);
});

test("CodePen reaches Mitsouko and Rosie", () => {
  assert.ok(AGENTS.mitsouko.system.includes(CODEPEN_KNOWLEDGE));
  const r = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.match(r, /ROSIE_SYSTEM \+ CODEPEN_KNOWLEDGE/);
  assert.ok(!/BOTZO/.test(r), "no competitor talk on Rosie's public page");
});

test("Midjourney, ComfyUI and Runway reach Mitsouko (full) and Rosie (public short version)", async () => {
  const { AI_VISUAL_TOOLS } = await import("../ai-visual-tools-knowledge.mjs");
  assert.ok(AGENTS.mitsouko.system.includes(AI_VISUAL_TOOLS));
  const r = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.match(r, /ROSIE_SYSTEM \+ CODEPEN_KNOWLEDGE \+ AI_VISUAL_TOOLS_SHORT/);
});

test("Mariska knows the daily manifestation practice and the tools Tania shared", async () => {
  const { MANIFESTATION_KNOWLEDGE } = await import("../ai-visual-tools-knowledge.mjs");
  assert.ok(AGENTS.mariska.system.includes(MANIFESTATION_KNOWLEDGE));
  assert.match(MANIFESTATION_KNOWLEDGE, /MANIFESTIVE/); assert.match(MANIFESTATION_KNOWLEDGE, /Victoria Jackson/);
  assert.match(MANIFESTATION_KNOWLEDGE, /Never promise/);
});

test("Sebastien (229 line) books with Rachel's inbound calendar tools and never gets his AI Office notes on the phone", () => {
  const vc = fs.readFileSync(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
  assert.match(vc, /a === "sebastien" \? \["caller", "slotsIn", "bookIn"\]/);
  assert.match(vc, /notes = name === "sebastien" \? \[\] : phoneNotes/);
});

test("WebSwan email layout: compliance news with the checker, the four product buttons and Schedule a call", async () => {
  const { brandedEmailHtml, emailKind, EMAIL_LINKS } = await import("../email-layout.mjs");
  const h = brandedEmailHtml("<p>Hello</p>", { kind: "compliance", state: "NY" });
  for (const x of ["Compliance news", "New York", EMAIL_LINKS.checker, EMAIL_LINKS.diy, EMAIL_LINKS.directory, EMAIL_LINKS.lawsuits, EMAIL_LINKS.grace, EMAIL_LINKS.swandesk, "Schedule a call", "tel:+13162486839", "<p>Hello</p>"]) assert.ok(h.includes(x), x);
  assert.ok(!/<script/i.test(h));
  assert.equal(emailKind("Is your nonprofit website ready for donations?"), "grace");
  assert.equal(emailKind("Your website audit"), "compliance");
  assert.ok(AGENTS.eva.system.includes("EMAIL LAYOUT"));
});

test("the 3 email templates reach the real email agents, Tatiana included", async () => {
  const { AGENTS } = await import("../team.mjs");
  for (const k of ["eva", "sebastien", "campaign"]) assert.match(AGENTS[k].system, /THE 3 TEMPLATES/, k);
});
