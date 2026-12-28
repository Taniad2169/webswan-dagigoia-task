// Tania, Dec 7 2026 -- Workstream C: Rebecca is the on-demand floating outbound caller AND appointment setter
// (for Tania and Jonathan), fluent in English/Spanish/Brazilian Portuguese; Rachel's automatic outbound
// follow-ups stop; George and rachelout are on DIALER_OFF; her after-call reports go to her own desk.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { validateAssembledPrompt } from "../prompt-safeguards.mjs";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const voiceCalls = read("../../functions/voice-calls.mjs");
const [how, script, reb] = CALL_BLOCKS.rebecca;
const all = how + script + reb;

test("Rebecca's prompt: books the appointment herself with her calendar tools, routing compliance to Jonathan and products to Tania", () => {
  assert.match(how, /BOOKING THE APPOINTMENT/);
  assert.match(how, /check_availability/);
  assert.match(how, /book_appointment/);
  assert.match(how, /Jonathan/);
  assert.match(how, /Tania/);
  for (const product of ["Advertising / WebSwan Media Network", "SwanDesk AI", "Sentinel DIY", "Website development"]) assert.ok(how.includes(product), product);
  assert.match(how, /Never book a time that did not come from check_availability/i);
  assert.match(how, /Only say it is booked after book_appointment succeeds/i);
});

test("Rebecca's prompt: the old 'Rachel will call to set the appointment' close and 'never books' rule are gone", () => {
  assert.doesNotMatch(all, /Rachel will call/i);
  assert.doesNotMatch(all, /Rachel, our appointment coordinator, will follow up/i);
  assert.doesNotMatch(all, /never (?:close a sale or )?book\/confirm/i);
  assert.doesNotMatch(how, /Rachel owns the actual appointment/i);
  assert.match(script, /Tania's team will follow up/i, "keeps a no-booking fallback");
});

test("Rebecca's prompt keeps her identity and safety rules while booking", () => {
  assert.match(how, /Introduce yourself as Rebecca -- never Mariska/);
  assert.match(how, /ONE question at a time/i);
  assert.match(how, /EMAIL CONFIRMATION/);
  assert.match(how, /Never say an email was sent until delivery is confirmed/i);
  assert.match(how, /RESPECT A REFUSAL/);
  assert.match(script, /recording notice only where the phone rules require it/i); // Dec 25 2026
});

test("Rebecca's prompt: speaks English, Spanish AND Brazilian Portuguese by the prospect's preference, keeping her own voice", () => {
  assert.match(how, /ENGLISH, SPANISH OR BRAZILIAN PORTUGUESE/);
  assert.match(how, /português do Brasil/);
  assert.match(how, /never European Portuguese/i);
  assert.match(how, /own warm voice and accent/i);
});

test("Rebecca's prompt: takes either a campaign or Tania's per-call brief ({{task}}), and still stops when neither is present", () => {
  assert.match(how, /both the campaign script and the brief are missing/);
  // Dec 28 2026: each placeholder is filled in full everywhere it appears, so the live prompt carries each exactly once.
  const full = withPhoneRules(CALL_BLOCKS.rebecca.join("\n\n"), "rebecca");
  for (const v of ["{{task}}", "{{campaign_script}}"]) assert.equal(full.split(v).length - 1, 1, v + " must appear once");
});

test("Rebecca's rebuilt prompt stays under the hard cap with headroom", () => {
  const full = withPhoneRules(CALL_BLOCKS.rebecca.join("\n\n"), "rebecca");
  const check = validateAssembledPrompt(full, { agentKey: "rebecca" });
  assert.equal(check.overHardCap, false, check.reason);
  assert.equal(check.ok, true);
  assert.ok(full.length < 29000, "assembled length " + full.length + " -- keep headroom under the 30,000 hard cap for coaching notes");
});

test("voice-calls.mjs: Rebecca may call in Portuguese on her own agent (same fall-back pattern as Alek's pt)", () => {
  assert.match(voiceCalls, /rebecca: \["en", "es", "pt"\]/);
  assert.match(voiceCalls, /\(name === "alek" \|\| name === "rebecca"\) && lang === "pt"/);
  assert.match(voiceCalls, /async function rebeccaLanguage/);
  assert.doesNotMatch(voiceCalls, /rebeccain: \["en", "es", "pt"\]/, "her inbound twin stays English/Spanish");
});

test("voice-calls.mjs: manual start sends Rebecca's brief as {{task}} in floating mode and checks silence/Sunday for her", () => {
  assert.match(voiceCalls, /rbBrief \? MODES\.floating : "standard"/);
  assert.match(voiceCalls, /rbBrief \? rbBrief : "none"/);
  assert.match(voiceCalls, /rebeccaCanDialWithBrief\(b\.campaign, rbBrief\)/);
  assert.match(voiceCalls, /callerAllowed\("rebecca", sq\.silencedAgents\)/);
  assert.match(voiceCalls, /BRIEFED\(to\) && b\.mode === "floating" && task\.length < 10/);
});

test("voice-calls.mjs: a WorkPilot push to Rebecca becomes her floating brief, and no notes means no push", () => {
  assert.match(voiceCalls, /rbPushBrief/);
  assert.match(voiceCalls, /Rebecca needs your notes as the script\/brief/);
});

test("voice-calls.mjs: followup_call_rebecca is owner-only (not in WorkPilot's allowed list), approval-gated, and reuses the start gates", () => {
  assert.match(voiceCalls, /b\.action === "followup_call_rebecca"/);
  const viaOfficeLine = voiceCalls.split("\n").find((l) => l.includes("viaOffice && b.action !==")) || "";
  assert.ok(viaOfficeLine && !viaOfficeLine.includes("followup_call_rebecca"), "WorkPilot must not be able to start this");
  assert.match(voiceCalls, /f\.approved === false/);
  assert.match(voiceCalls, /b = \{ action: "start", agent: "rebecca"/);
});

test("rachel-followups.mjs: the scheduled run no longer dials anything", () => {
  const src = read("../../functions/rachel-followups.mjs");
  assert.doesNotMatch(src, /agents\/calls", \{ method: "POST"/);
  assert.doesNotMatch(src, /budgetRecord|startWatch|callerAllowed/);
  assert.match(src, /async function reportFinished/);
  assert.match(src, /export async function rachelDailyDoneReport/);
});

test("rebecca-after-call.mjs: ON HOLD (no schedule), reports to her own desk AND (Tania, Dec 10) a short line to Mariska, cannot dial or double-file in WorkPilot", () => {
  const src = read("../../functions/rebecca-after-call.mjs");
  assert.match(src, /export const config = \{\};/);
  assert.doesNotMatch(src, /^export const config = \{ schedule/m);
  assert.match(src, /addMessages\("mariska"/); // Dec 10 2026: "the 2 of them report to Mariska like the others" -- supersedes the Dec 7 rule
  assert.match(src, /addMessages\("rebecca"/);
  assert.doesNotMatch(src, /method: "POST"/);
  assert.doesNotMatch(src, /queueSebastienAction/);
});

test("voice-tools.mjs: bookings about advertising, SwanDesk, Sentinel or website development stay with Tania (no Jonathan callback)", () => {
  const src = read("../../functions/voice-tools.mjs");
  const m = src.match(/!(\/advertis[^\n]*?\/i)\.test\(note \+ " " \+ practice\)/);
  assert.ok(m, "routing regex still present");
  const re = eval(m[1]);
  for (const t of ["Advertising / WebSwan Media Network: interested", "SwanDesk AI trial", "Sentinel DIY demo", "Website development quote"]) assert.ok(re.test(t), t + " must stay with Tania");
  assert.equal(re.test("Interested in HIPAA and ADA website compliance review"), false, "compliance interest must route to Jonathan");
});

test("voice-studio: the silence menu label for the key rebecca says Rebecca, not Mariska; the follow-up list has the Call now with Rebecca button", () => {
  const html = read("../../../voice-studio/index.html");
  assert.match(html, /SILENCE_LABEL = \{[^}]*rebecca: 'Rebecca'/);
  assert.match(html, /rfCallRebecca\('\$\{x\.id\}'\)/);
  assert.match(html, /action: 'followup_call_rebecca'/);
  assert.match(html, /Script \/ brief for this call/);
});
