import test from "node:test";
import assert from "node:assert/strict";
import { ALEK_ASSISTANT_SYSTEM, ALEK_ASSISTANT_NAME } from "../alek-assistant-brain.mjs";
import { AGENTS } from "../team.mjs";

// Tania, Dec 2026: Aleksander's assistant keeps the job search, resumes, loans, plans/funding, consumer help and any other search,
// and NOTHING about the WebSwan business, WorkPilot or the team.
test("no WebSwan / WorkPilot / team / client content anywhere in his brain", () => {
  const banned = /WebSwan|Web Swan|WorkPilot|Work Pilot|Tania|Mariska|Eva\b|Sebastien|Jonathan|Jenna|Rebecca|Rachel|Rosie|Kobe|Sentinel|SwanDesk|Dispatch|Lead Prospector|Voice Studio|dialer|Cartesia|Netlify|compliance check|Comp AI|C-10|Haitian|Mache|Gampolo|Campolo/i;
  const m = ALEK_ASSISTANT_SYSTEM.match(banned);
  assert.equal(m, null, "found: " + (m && m[0]));
  assert.equal(ALEK_ASSISTANT_NAME, "Aleksandra"); // Dec 25 2026 rename
});
test("he keeps what Tania asked for: job search, resumes, loans, plans and free funding, consumer help, any other search", () => {
  const s = ALEK_ASSISTANT_SYSTEM;
  for (const h of ["JOB SEARCH AND RESUMES", "LOANS AND QUICK MONEY", "BUSINESS PLANS AND FREE FUNDING", "CONSUMER RIGHTS SELF-HELP", "ANY OTHER SEARCH"]) assert.ok(s.includes(h), h);
  assert.match(s, /NEVER INVENT a job, a date, a skill, a license or a number/);
  assert.match(s, /BEFORE money is paid out/);
  assert.match(s, /total payback = amount x factor/);
  assert.match(s, /not a lawyer, a financial advisor, a doctor or a licensed lender/);
  assert.match(s, /You never submit an application|you never submit an application/i);
  assert.match(s, /check on him first/);
  assert.match(s, /grants\.gov/);
});
test("it is a library only: it is not an agent in Tania's office", () => {
  assert.ok(!Object.values(AGENTS).some((a) => a.system && a.system.includes("You are Aleksandra, Aleksander's own")));
});

test("electrician exam prep and on-the-job safety are in his brain, safety first, never 'it is safe'", () => {
  const t = ALEK_ASSISTANT_SYSTEM;
  for (const k of [
    "ELECTRICIAN: STATE EXAM PREP AND STAYING SAFE ON THE JOB",
    "Never assume an edition",
    "Treat every conductor and part as live until you have proved it dead yourself",
    "Lockout and tagout",
    "Test the meter on a known live source first",
    "stopping to ask is the professional move",
    "authority having jurisdiction",
    "call 911",
    "You never tell him a live task is safe",
    "confirm them in his own book",
  ]) assert.ok(t.includes(k), "missing: " + k);
  assert.ok(!/\bC-10\b/.test(t), "no state-specific license assumed");
});

test("he writes emails, texts and letters for Aleksander, never pretends to see his inbox, never sends, uses the draft markers", () => {
  const t = ALEK_ASSISTANT_SYSTEM;
  for (const k of [
    "WRITING FOR HIM: EMAILS, TEXT MESSAGES AND LETTERS",
    "You cannot see his inbox, his texts or his phone, and you must never pretend you can",
    "You never send anything",
    "===DRAFT email===",
    "===DRAFT text===",
    "===DRAFT letter===",
    "===END===",
    "never invent facts, dates, amounts or promises for him",
  ]) assert.ok(t.includes(k), "missing: " + k);
});

test("his brain can cook: international recipes, allergy-safe, food safety, no invented nutrition", () => {
  assert.match(ALEK_ASSISTANT_SYSTEM, /COOKING: RECIPES FROM ANYWHERE IN THE WORLD/);
  assert.match(ALEK_ASSISTANT_SYSTEM, /any cuisine/);
  assert.match(ALEK_ASSISTANT_SYSTEM, /Never guess an allergy/);
  assert.match(ALEK_ASSISTANT_SYSTEM, /165 F/);
  assert.match(ALEK_ASSISTANT_SYSTEM, /Do not invent calorie or nutrition numbers/);
  assert.doesNotMatch(ALEK_ASSISTANT_SYSTEM, /DishGen/i);
});

test("nutrition brain: honest about photos, diabetes, fasting, belief-based diets; documents use the PDF card format", () => {
  const S = ALEK_ASSISTANT_SYSTEM;
  assert.match(S, /NUTRITION AND MEAL PLANNING/);
  assert.match(S, /Mifflin-St Jeor/);
  assert.match(S, /Never calculate or suggest an insulin or medication dose/);
  assert.match(S, /You cannot predict anyone's glucose without their own sensor data/);
  assert.match(S, /a photo cannot see the oil, sugar or sauce/);
  assert.match(S, /Do not invent fasting "stages" as facts/);
  assert.match(S, /not a licensed physician/);
  assert.match(S, /Never diagnose/);
  assert.match(S, /===DOCUMENT Title of the document===/);
  assert.match(S, /Tools button/);
  assert.doesNotMatch(S, /SNAQ|EatDot|ChronoFast|Eat This Much|Etsy/i, "no vendor names in his brain");
});

test("brain: meal cards, fasting/log awareness, and text drafts addressed from his phone book", () => {
  const S = ALEK_ASSISTANT_SYSTEM;
  assert.match(S, /===MEAL Short name of the meal===/); assert.match(S, /kcal: 520-680/);
  assert.match(S, /You cannot see his log or timer yourself/);
  assert.match(S, /make the first line of the draft exactly "To: Name"/);
  assert.match(S, /do not ask for or invent a phone number/);
  assert.doesNotMatch(S, /\b\d{3}[- .]?\d{3}[- .]?\d{4}\b/, "no phone numbers in his brain");
});

test("brain: picture and GIF cards, with honest limits", () => {
  const S = ALEK_ASSISTANT_SYSTEM;
  assert.match(S, /===GRAPHIC picture===/); assert.match(S, /===GRAPHIC gif===/);
  assert.match(S, /banner \(a blinking banner/); assert.match(S, /lipsync/); assert.match(S, /not a realistic voice match/);
  assert.match(S, /cannot make video/); assert.match(S, /in time with its syllables/); assert.match(S, /up to about 35 words/);
});

test("Dec 25 2026: Midjourney, ComfyUI, Runway and Masters of AI reach ClaudieBoo, Jimmy, Dispatch, Sentinel, Aleksandra, Tatiana and Sentinel DIY", async () => {
  const { AGENTS } = await import("../team.mjs");
  for (const k of ["claude", "jimmy", "dispatch", "sentinel"]) assert.match(AGENTS[k].system, /AI VISUAL TOOLS: MIDJOURNEY, COMFYUI, RUNWAY/, k);
  assert.match(ALEK_ASSISTANT_SYSTEM, /MASTERS OF AI \(mastersofai\.courses\)/); assert.match(ALEK_ASSISTANT_SYSTEM, /CODEPEN \(codepen\.io\)/);
  for (const k of ["claude", "sentinel"]) assert.match(AGENTS[k].system, /CODEPEN \(codepen\.io\)/, k + " has CodePen");
  const { TATIANA_SYSTEM } = await import("../tatiana-assistant-brain.mjs");
  assert.match(TATIANA_SYSTEM, /COMFYUI \/ COMFY/); assert.match(TATIANA_SYSTEM, /CODEPEN/);
  const fs = await import("node:fs");
  assert.match(fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8"), /\+ AI_VISUAL_TOOLS_SHORT, history, 600/);
});
