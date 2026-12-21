import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { AGENTS, DEFAULT_BRAINS } from "../team.mjs";
import { DISPATCH_OUTREACH_BRIEF as B, OUTREACH_EMAILS, OUTREACH_RESEARCH, textForSiteDetect, pickSite } from "../outreach-knowledge.mjs";
import { CAMPAIGN_BUILDER_SYSTEM as C } from "../campaign-builder-brain.mjs";
import { agentKeyByName, actionsHelp } from "../agent-actions.mjs";
import { ALEK_ASSISTANT_SYSTEM } from "../alek-assistant-brain.mjs";

const MARK = "OUTREACH STRATEGIST, PROMPT WRITER AND COLD-CALL / COLD-EMAIL WRITER";

test("only Dispatch carries the full outreach brief, once; Alek's personal assistant does not", () => {
  const carriers = Object.entries(AGENTS).filter(([, a]) => String(a.system || "").includes(MARK));
  assert.deepEqual(carriers.map(([k]) => k), ["dispatch"]);
  assert.equal(AGENTS.dispatch.system.split(MARK).length - 1, 1);
  assert.ok(!ALEK_ASSISTANT_SYSTEM.includes(MARK));
  assert.ok(!/cold email|cold call script/i.test(ALEK_ASSISTANT_SYSTEM));
});

test("it teaches prompt writing for images, video, storyboards and phone agents", () => {
  for (const k of ["seven parts", "REFERENCE (one GOOD example and one BAD example", "SUCCESS BRIEF", "CONVERSATION", "IMAGE PROMPT", "VIDEO PROMPT", "STORYBOARD", "PROMPT FOR AN AI PHONE AGENT", "receptionist, executive assistant, legal-document helper, cold caller", "ALWAYS state the audio", "never re-introduce yourself", "not a lawyer", "about ten"]) assert.ok(B.includes(k), "missing: " + k);
});

test("it teaches cold call scripts and cold emails, and Tania's own formats and approved scripts win", () => {
  for (const k of ["under 90 seconds", "TWO LIKELY OBJECTIONS", "answers that acknowledge and then ask a question back", "GATEKEEPER", "VOICEMAIL", "FOLLOW-UP EMAIL", "Tania's approved wording wins", "50 to 125 words", "ONE question or one clear next step", "Tania's exact formats WIN", "exactly three short paragraphs", "exactly two", "Never add an email signature", "REMOVE UNLESS SOURCED"]) assert.ok(B.includes(k), "missing: " + k);
});

test("it researches a lead first: email domain, website, social pages, a 1 to 10 fit per service with reasoning", () => {
  for (const k of ["FROM AN EMAIL ADDRESS", "free mail address", "READ THE SOCIAL PAGES", "refuse automated readers", "ask Tania to paste", "from 1 to 10 for each WebSwan service", "show your reasoning", "an inference from public material", "never use anything about health, family or private life"]) assert.ok(B.includes(k), "missing: " + k);
});

test("it plans campaigns as a strategist and stays honest", () => {
  for (const k of ["THIS WEEK'S THREE ACTIONS", "WHO DOES WHAT", "WHAT TO TRACK", "Do Not Call registry", "not a lawyer", "presses send", "Nothing is bulk-sent", "never call an address \"verified\"", "vendors' own testing", "you have no login to any prompt or script tool and you never say you ran one"].map((x) => x.replace("you have", "you have"))) {
    assert.ok(B.toLowerCase().includes(k.toLowerCase()), "missing: " + k);
  }
});

test("no vendor or product names appear inside the prompt text", () => {
  for (const v of ["Overloop", "CloudTalk", "Edithly", "Vozah", "Claygent", "Clay.com", "Kendo", "Prompt Cowboy", "Apollo", "Instantly", "Gong", "Salesforce", "HubSpot"]) {
    assert.ok(!B.includes(v), "vendor in brief: " + v);
    assert.ok(!C.includes(v), "vendor in campaign brain: " + v);
  }
});

test("Tatiana exists as Dispatch's sub-agent and Dispatch can assign it by name", () => {
  const a = AGENTS.campaign;
  assert.ok(a && a.name === "Tatiana" && a.photo === "img/tatiana-email.gif");
  assert.equal(agentKeyByName("Campaign"), "campaign"); assert.equal(agentKeyByName("Tatiana"), "campaign"); assert.equal(agentKeyByName("tatiana lambert"), "campaign");
  assert.ok(actionsHelp("dispatch").includes("Tatiana (Email-campaign builder"));
  assert.ok(B.includes("((ASK: Tatiana |"));
  assert.equal(DEFAULT_BRAINS.campaign, "claude");
  assert.ok(fs.existsSync(new URL("../../../team/img/tatiana-email.gif", import.meta.url)));
  const page = fs.readFileSync(new URL("../../../team/index.html", import.meta.url), "utf8");
  assert.ok(/"dispatch", "campaign", "mariska"/.test(page) && /campaign: \{ name: "Tatiana"/.test(page));
});

test("Tatiana never sends, hands drafts to Eva with the same line Kobe uses, and follows the Mariska rule", () => {
  const ASK = "((ASK: Eva | to: <email>; subject: <subject>; body: <the full email exactly as written>; attach: <PDF or none>; links: <links in the body or none>; practice: <business name>; contact: <the person's name, or none>; website: <url>; state: <state>; phone: <phone or none>))";
  assert.ok(C.includes(ASK));
  assert.ok(AGENTS.sdr.system.includes(ASK), "Kobe's hand-off line changed; keep the two identical");
  for (const k of ["NEVER send an email", "Tania reads them and presses send herself", "REPORT TO MARISKA ONLY WHEN TANIA NAMES HER, NEVER ON CONVERSATION OR ORDINARY TASKS", "never invent an address", "no signature", "never say a practice is \"compliant\" or \"certified\"", "do not touch Alek's or anyone's personal assistant"]) assert.ok(C.toLowerCase().includes(k.toLowerCase()), "missing: " + k);
  assert.ok(C.includes(OUTREACH_EMAILS) && C.includes(OUTREACH_RESEARCH));
});

test("a free mailbox is never treated as the lead's website; a business address keeps its domain", () => {
  assert.equal(textForSiteDetect("check drsmith@gmail.com please").includes("gmail"), false);
  assert.equal(textForSiteDetect("email a.b@yahoo.com. thanks").includes("yahoo"), false);
  assert.ok(textForSiteDetect("inspect dr.lee@leedental.com").includes("leedental.com") && !textForSiteDetect("inspect dr.lee@leedental.com").includes("dr.lee"));
  assert.ok(textForSiteDetect("x@mail.practice.com now").includes("practice.com"));
  assert.ok(textForSiteDetect("bob@outlook.com and www.bobsplumbing.com").includes("www.bobsplumbing.com"));
  // the website finder used in functions/team.mjs
  const src = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.ok(src.includes('agent === "campaign"') && src.includes("&& pickSite(text);"));
  assert.equal(pickSite("look at drsmith@gmail.com"), "");
  assert.equal(pickSite("look at dr.lee@leedental.com"), "leedental.com");
  assert.equal(pickSite("dr.lee@leedental.com and https://www.leedental.net/about"), "https://www.leedental.net/about", "an explicit link beats the domain inside an email");
  assert.equal(pickSite("replied@x.com and also leedental.com"), "leedental.com", "a bare domain beats the domain inside an email");
  assert.equal(pickSite("nothing here"), "");
});

test("the Task menu and How to use panel exist on Dispatch's chat, and Dispatch knows every starter the menu writes", () => {
  const page = fs.readFileSync(new URL("../../../team/index.html", import.meta.url), "utf8");
  assert.ok(page.includes('if (k === "dispatch") dispatchBar();'), "the bar must be wired for Dispatch only");
  assert.ok(page.includes('id="taskSel"') && page.includes('id="howBtn"') && page.includes("function howPanel()"));
  assert.ok(/max-width:100%;min-width:0/.test(page), "the select must not push the phone layout wider than the screen");
  const starters = [...page.matchAll(/\["[^"]+", "(TASK: [A-Z ]+?)\\n/g)].map((m) => m[1]);
  assert.equal(starters.length, 7, "seven task starters: " + starters.join(", "));
  const brief = AGENTS.dispatch.system;
  for (const st of starters) assert.ok(brief.includes(st), "Dispatch does not know the starter " + st);
  for (const k of ["THE TASK MENU IN YOUR CHAT", "ONE short round", "you do not edit the file yourself", "Never say you edited, made or sent a file you did not"]) assert.ok(brief.includes(k), "missing: " + k);
  assert.ok(!AGENTS.campaign.system.includes("THE TASK MENU IN YOUR CHAT"));
  // the panel never promises what Dispatch cannot do
  assert.ok(page.includes("never says he edited a file he did not") && page.includes("He never sends an email"));
});
