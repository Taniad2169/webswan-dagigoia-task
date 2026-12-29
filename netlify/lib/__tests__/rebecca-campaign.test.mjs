// Tania, Dec 9 2026: Rebecca's ON-DEMAND CAMPAIGN. Leads pushed from WorkPilot (or typed in Voice Studio) carry their OWN script;
// approving one makes it dial automatically at 8 AM Pacific (East) / 10 AM Pacific (West), Mon-Thu, through the existing auto-dialer.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { autoDialDue } from "../rebecca-auto.mjs";
import { nextRachelSlot } from "../rachel-pipeline.mjs";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
// Dec 12 2026: Jenna only calls Mon-Thu (dialer-plan's STANDING_PLAN_DAYS), so planTaskFor("jenna", ...) correctly
// returns "" on a Friday, Saturday or Sunday -- she has no focus those days. The tests below are about WHAT she
// says when she IS calling, not about which days she calls, so they pin the clock to a Wednesday. Without this
// they pass Mon-Thu and fail Fri-Sun; they were found red on Saturday Dec 12 2026 and the CODE was correct.
// Never "fix" this by loosening the assertion to tolerate an empty task -- an empty task is a real failure on a
// calling day, and that is what these must keep catching.
function onACallingDay(fn) {
  const Real = Date, pinned = new Real("2026-12-09T20:00:00Z").getTime(); // Wednesday, noon Pacific
  class Pinned extends Real {
    constructor(...a) { return a.length ? new Real(...a) : new Real(pinned); }
    static now() { return pinned; }
  }
  globalThis.Date = Pinned;
  try { return fn(); } finally { globalThis.Date = Real; }
}

const vc = read("../../functions/voice-calls.mjs");
const vs = read("../../../voice-studio/index.html");

test("followup_add takes a script, approve flag and on-demand source; dedupes by phone; approved leads get the next 8/10 AM Pacific slot", () => {
  assert.match(vc, /const script = clean\(f\.script, 6000\), wantApprove = f\.approve === true/);
  assert.match(vc, /rec\.source = "on-demand"/);
  assert.match(vc, /if \(script\.length >= 20\) \{ rec\.script = script; rec\.preparedAt/);
  assert.match(vc, /if \(wantApprove && rec\.script\) \{ rec\.approved = true/);
  assert.match(vc, /nextRachelSlot\(new Date\(\), st\)/);
  assert.match(vc, /x\.status === "scheduled" && dd\(x\.phone\) === dd\(phone\)/);
});

test("followup_update: edit script, approve (needs a script), pause; only scheduled follow-ups", () => {
  assert.match(vc, /b\.action === "followup_update"/);
  assert.match(vc, /Add the script Rebecca should follow first, then approve\./);
  assert.match(vc, /u\.approve === false\) \{ x\.approved = false/);
  assert.match(vc, /That follow-up is already "? ?\+ x\.status|already " \+ x\.status/);
});

test("on-demand calls are COLD: the brief never says Tania emailed them or that Jenna called, and uses the standing rebuttal", () => {
  assert.match(vc, /const fOD = f\.source === "on-demand"/);
  assert.match(vc, /This is a COLD call: nobody has emailed or spoken to them before/);
  assert.match(vc, /fOD && fkind === "compliance" && "STANDING REBUTTAL/);
  assert.match(vc, /!fOD && fkind === "compliance" && "MANDATORY: use this COMPLIANCE FOLLOW-UP SCRIPT/);
  assert.match(vc, /REBECCA'S SCRIPT FOR THIS PROSPECT/);
  assert.match(vc, /Rebecca on-demand \(/);
});

test("an approved on-demand lead is auto-dial eligible only Mon-Thu inside the Pacific windows; West Coast not before 10 AM", () => {
  const slot = nextRachelSlot(new Date("2026-12-09T20:00:00Z"), "NY"); // Wed -> Thu 8 AM PT
  const ny = { status: "scheduled", approved: true, preparedAt: "x", script: "s".repeat(30), state: "NY", callAt: slot, kind: "advertising" };
  assert.equal(new Date(slot).toISOString(), "2026-12-10T16:00:00.000Z");
  assert.ok(autoDialDue(ny, new Date("2026-12-10T16:05:00Z")));
  const ca = Object.assign({}, ny, { state: "CA", callAt: nextRachelSlot(new Date("2026-12-09T20:00:00Z"), "CA") });
  assert.equal(ca.callAt, "2026-12-10T18:00:00.000Z");
  assert.ok(!autoDialDue(ca, new Date("2026-12-10T17:00:00Z")), "CA lead not before 10 AM PT");
  assert.ok(autoDialDue(ca, new Date("2026-12-10T18:05:00Z")));
  assert.ok(!autoDialDue(Object.assign({}, ny, { approved: false }), new Date("2026-12-10T16:05:00Z")), "unapproved never auto-dials");
  assert.ok(!autoDialDue(Object.assign({}, ny, { script: "", preparedAt: "" }), new Date("2026-12-10T16:05:00Z")), "no script never auto-dials");
  assert.ok(!autoDialDue(Object.assign({}, ny, { callAt: "2026-12-11T16:00:00.000Z" }), new Date("2026-12-12T16:05:00Z")), "Saturday never");
});

test("Voice Studio: script box + approve on the add form, per-row script editor, search kept, scripts parse", () => {
  assert.match(vs, /id="rfScript"/);
  assert.match(vs, /id="rfApprove"/);
  assert.match(vs, /function rfSaveScript/);
  assert.match(vs, /action: 'followup_update'/);
  assert.match(vs, /id="rfSearch"/);
  const m = [...vs.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].filter((x) => !/src=/.test(x[1]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-"));
  m.forEach((x, i) => { const f = path.join(dir, "s" + i + ".mjs"); fs.writeFileSync(f, x[2]); assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }), "inline script " + i + " must parse"); });
});

test("WorkPilot's signed-in token may add ONLY an on-demand follow-up (nothing else new), and its Rebecca send goes through followup_add", { skip: !fs.existsSync(new URL("../../../../daily-task/index.html", import.meta.url)) }, () => {
  assert.match(vc, /!\(b\.action === "followup_add" && b\.followup && b\.followup\.source === "on-demand"\)/);
  const wp = read("../../../../daily-task/index.html");
  assert.match(wp, /async function wpSendToRebeccaCampaign\(lead, approved\)/);
  assert.match(wp, /action: 'followup_add', followup: fu/);
  assert.match(wp, /source: 'on-demand'/);
  assert.match(wp, /approve: !!approved && script\.length >= 20/);
  assert.match(wp, /if \(agent === 'rachel'\) return wpSendToRebeccaCampaign\(/);
  assert.match(wp, /await wpSendToRebeccaCampaign\(Object\.assign\(\{\}, v\.live, \{ myNotes: v\.my, callScript: v\.script \}\), !!v\.approved\)/);
  assert.ok(!/Needs a ✅ first/.test(wp), "the old 'needs a check first' dead end is gone");
  const m = [...wp.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].filter((x) => !/src=/.test(x[1]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wp-"));
  m.forEach((x, i) => { const f = path.join(dir, "s" + i + ".mjs"); fs.writeFileSync(f, x[2]); assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }), "WorkPilot inline script " + i + " must parse"); });
});

test("practice_sim reads askAI's { text } -- it used to print \"[object Object]\" instead of the agent's words", () => {
  assert.match(vc, /const ai = await askAI\("claude", system, msgs, 400\)/);
  assert.match(vc, /ai && typeof ai === "object" \? ai\.text : ai/);
  assert.ok(!/String\(await askAI\("claude", system, msgs, 400\)/.test(vc));
});

test("Rebecca's call brief: 2-second silence re-ask with no invented questions, press 1 once, hang up after about 1 minute with no live person", () => {
  assert.match(vc, /CALL RULES \(Tania, Dec 9 2026\)/);
  assert.match(vc, /wait 2 seconds, then repeat that same question or ask again for the best email/);
  assert.match(vc, /never ask about new patients/);
  assert.match(vc, /you may press 1 once/);
  assert.match(vc, /within about 1 minute of the call connecting/);
  assert.match(vc, /hang up and do not leave a voicemail/);
});

test("Dec 9 2026: Jenna's opening has no 'How is it going?', attorneys are paused in both windows, and George stays on the permanent off list", async () => {
  const dp = await import("../dialer-plan.mjs");
  assert.equal(dp.JENNA_ATTORNEYS_PAUSED, true);
  assert.ok(dp.DIALER_OFF.includes("george") && dp.dialerOff("george"), "George never dials until Tania brings him back");
  assert.ok(dp.JENNA_COMPLIANCE_TASK.includes('"Hi, this is Jenna with WDS compliance. Is Doctor [first name] available?"'));
  assert.ok(!/"Hi, this is Jenna\. How is it going\? Is Doctor/.test(dp.JENNA_COMPLIANCE_TASK));
  const pr = read("../phone-rules.mjs");
  assert.ok(/This call is being recorded\./.test(pr) && /all-party-consent states/.test(pr)); // Dec 25 2026: notice only where required
  assert.ok(/never say \\"How is it going\?\\"/i.test(pr));
});

test("Jenna never holds a silence longer than 2 seconds; no answer after the availability question goes straight to the email ask", async () => {
  const dp = await import("../dialer-plan.mjs");
  assert.match(dp.JENNA_COMPLIANCE_TASK, /PAUSE at most 2 seconds\. If nobody answers and nobody is talking after 2 seconds/);
  assert.match(dp.JENNA_COMPLIANCE_TASK, /NEVER hold a silence longer than 2 seconds anywhere on this call/);
  const cs = read("../call-scripts.mjs");
  assert.match(cs, /THEN pause 2 seconds max: no answer and no one talking/);
});

test("Jenna's SECOND window is DOCTORS: every Chicago doctor lead fits it and reads the doctor compliance script; every law firm is refused in both windows", async () => {
  const dp = await import("../dialer-plan.mjs");
  const doctors = ["Roots Family Chiropractic", "In Motion Physical Therapy", "Always There Dental Care", "Seder Orthodontics - Chicago", "Bloom Plastic Surgery", "John Kim, MD, FACS", "Chicago Spine and Sports", "pulp&dentin", "North Ave Braces", "Loop Physical Therapy"];
  for (const b of doctors) {
    const lead = { business: b, name: "", state: "IL", vertical: "doctor", agent: "jenna" };
    assert.ok(!dp.leadIsLegal(lead), b + " is not a law firm");
    assert.ok(dp.jennaLeadFitsNow(lead, 1, 11 * 60 + 30), b + " fits the second window (11 AM to 3 PM)");
    assert.ok(dp.jennaLeadFitsNow(lead, 0, 8 * 60), b + " fits the morning window");
  }
  const laws = [{ business: "Chivis Law Firm", state: "TX", vertical: "attorney" }, { business: "Silberman Law Firm, PLLC", state: "TX" }, { business: "Wilson Legal Group", state: "TX", vertical: "attorney-compliance" }];
  for (const l of laws) { assert.ok(dp.leadIsLegal(l)); assert.ok(!dp.jennaLeadFitsNow(l, 0, 8 * 60) && !dp.jennaLeadFitsNow(l, 1, 12 * 60), l.business + " is refused in BOTH windows"); }
  const task = onACallingDay(() => dp.planTaskFor("jenna", { business: "Always There Dental Care", name: "Scott Stiffle", state: "IL", vertical: "doctor" }, "none listed"));
  assert.ok(task.length > 0, "on a calling day she must have a script");
  // Dec 12 2026: the old assertion looked for the single phrase "Hi, this is Jenna. Is Doctor [first name]
  // available?" but it was written as `includes(...) || task.length > 0`, so the phrase was never actually
  // required -- and the Dec 10 rework split her opening into a greeting plus a separate availability question,
  // so that exact phrase no longer exists anywhere in the script. Assert what the doctor script really
  // guarantees now, and that a doctor lead is NOT handed the attorney WSMN/ads script.
  assert.match(task, /"Is Dr\. \[doctor's name\] available\?"/, "the doctor availability question");
  assert.match(task, /HIPAA, ADA/, "the doctor compliance purpose");
  assert.ok(!/still accepting new clients/i.test(task), "a doctor lead must never get the attorney ads script");
});

test("the same cold-opener never re-calls a practice within 30 days; other agents and follow-ups are exempt", async () => {
  const { isRepeatColdCall } = await import("../lead-memory.mjs");
  const day = 864e5, now = Date.now();
  assert.equal(isRepeatColdCall({ lastAgent: "jenna", updatedAt: now - 3 * day }, "jenna"), true);
  assert.equal(isRepeatColdCall({ lastAgent: "jenna", updatedAt: now - 31 * day }, "jenna"), false);
  assert.equal(isRepeatColdCall({ lastAgent: "rebecca", updatedAt: now - 1 * day }, "jenna"), false); // different agent = isDuplicateContact's job
  assert.equal(isRepeatColdCall({ lastAgent: "rebecca", updatedAt: now - 1 * day }, "rebecca"), false);
  assert.equal(isRepeatColdCall(null, "jenna"), false);
  const ad = fs.readFileSync(new URL("../../functions/voice-autodial.mjs", import.meta.url), "utf8");
  assert.ok(/!lead\.followup && isRepeatColdCall\(memo, name\)/.test(ad) && /!lead\.followup && isRepeatColdCall\(idMemo, name\)/.test(ad));
  const vc = fs.readFileSync(new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
  assert.ok(/l\.status === "called" && Date\.now\(\) - \(l\.calledAt \|\| 0\) < 30 \* 864e5/.test(vc));
});

test("Sentinel supervisor: failures + finish notes stay short, and Sentinel runs on DeepSeek for now", async () => {
  const { upsertWatch, watchText } = await import("../sentinell-watch.mjs");
  const t0 = Date.parse("2026-12-10T17:00:00Z");
  let chat = upsertWatch([], "start", t0, "a1");
  assert.equal(chat.length, 1); assert.equal(chat[0].kind, "sentinell-watch"); assert.match(chat[0].text, /started a design chat/);
  chat = upsertWatch(chat, "fail", t0 + 90e3, "a3"); assert.equal(chat.length, 2); assert.match(chat[1].text, /could not answer/);
  assert.equal(watchText("nope", t0), ""); assert.equal(upsertWatch(chat, "nope", t0, "x").length, 2);
  const sb = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.ok(/const SENTINELL_PROVIDER = "deepseek"/.test(sb) && /askAI\(SENTINELL_PROVIDER,/.test(sb));
  assert.ok(/await watch\("fail", founder\)/.test(sb) && (sb.match(/await watch\("done", founder\)/g) || []).length === 3); // chat, Stripe confirmation, contest winner code (Dec 28)
  assert.ok(/if \(isFounder\) return;/.test(sb));
});

test("Sentinel DIY (Dec 10): every visitor gets ONE detailed Dispatch note that updates, and only relights when something changed", async () => {
  const { upsertSessionNote, sessionNoteBody } = await import("../sentinell-watch.mjs");
  const t0 = Date.parse("2026-12-10T17:00:00Z");
  const snap = { sid: "sv1", lang: "es", firstMessage: "Hola, quiero una pagina para mi salon <b>x</b>", messages: 1, fields: {}, approved: false, paid: false, leadQueued: false };
  let chat = upsertSessionNote([], snap, t0, "n1");
  assert.equal(chat.length, 1); assert.equal(chat[0].sid, "sv1"); assert.match(chat[0].text, /Language: Spanish/); assert.match(chat[0].text, /First thing they said: "Hola/); assert.ok(!/<b>/.test(chat[0].text));
  // same facts again -> nothing is rewritten (no dot spam from a long chat)
  const same = upsertSessionNote(chat, Object.assign({}, snap), t0 + 60e3, "n2"); assert.equal(same, chat); assert.equal(same[0].id, "n1");
  // a detail arrives -> the SAME visitor's note is refreshed (still one note), moved to the bottom, new id
  chat = [{ id: "z", role: "assistant", text: "other" }].concat(chat).concat([{ id: "after", role: "assistant", text: "later" }]);
  const snap2 = Object.assign({}, snap, { messages: 4, fields: { businessName: "Luna Salon", tagline: "Hair you love", color: "teal", graphicsChoice: "custom", phone: "(555) 010-1234", email: "luna@example.com", deliveryChoice: "appointment", apptDay: "Fri", apptTime: "2 PM", apptTimezone: "PT" } });
  chat = upsertSessionNote(chat, snap2, t0 + 5 * 60e3, "n3");
  assert.equal(chat.filter((c) => c.sid === "sv1").length, 1); assert.equal(chat[chat.length - 1].id, "n3");
  assert.match(chat[chat.length - 1].text, /Business: Luna Salon/); assert.match(chat[chat.length - 1].text, /Contact: \(555\) 010-1234 · luna@example.com/); assert.match(chat[chat.length - 1].text, /appointment Fri 2 PM PT/);
  // a different visitor gets their own note
  chat = upsertSessionNote(chat, { sid: "sv2", lang: "en", firstMessage: "hi", messages: 1, fields: {} }, t0 + 6 * 60e3, "n4");
  assert.equal(chat.filter((c) => c.ev === "session").length, 2);
  // finished + paid
  assert.match(sessionNoteBody(Object.assign({}, snap2, { approved: true, paid: true, payAmount: 698, leadQueued: true })), /FINISHED -- lead queued/);
  assert.match(sessionNoteBody(Object.assign({}, snap2, { paid: true, payAmount: 698 })), /PAID \$698/);
  // wiring: a note after every saved turn, founder tests never ping, and a failed note never breaks the chat
  const sb = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.ok(/await watchSession\(session, sessionId, lang, founder\)/.test(sb) && /async function watchSession\(session, sessionId, lang, isFounder\) \{\n  if \(isFounder\) return;/.test(sb));
});

test("Jenna gatekeeper answers (Dec 10): no-name opening is 'the doctor', 'Who's calling' gets no second Hi", async () => {
  const { planTaskFor } = await import("../dialer-plan.mjs");
  const t = onACallingDay(() => planTaskFor("jenna", { business: "Glenwood Dental", name: "", state: "IL", vertical: "doctor" })) || "";
  assert.ok(t.length > 0, "on a calling day she must have a script at all");
  assert.ok(/Hi, this is Jenna with WDS compliance\. Is the doctor available\?/.test(t), "no-name opening");
  assert.ok(/NEVER ask them to repeat their name/.test(t), "never ask who they are");
  assert.ok(/NEVER "Is Doctor available\?"/.test(t), "never 'Is Doctor available?'");
  assert.ok(/"Who's calling\?"[^]*"This is Jenna with WDS compliance\."/.test(t), "who's calling -> This is Jenna with WDS compliance");
  assert.ok(/audit review on HIPAA, ADA and patient privacy policy/.test(t), "gives the purpose");
});

test("Dec 10 2026 (later): Rebecca's automatic dialing of Done-checked leads stays ON, and the switch still works", async () => {
  const { REBECCA_AUTO_DIAL } = await import("../rebecca-auto.mjs");
  assert.equal(REBECCA_AUTO_DIAL, true);
  const f = read("../../functions/rachel-followups.mjs");
  assert.ok(/async function autoDialRebecca\(store\) \{\s*if \(!REBECCA_AUTO_DIAL\) return;/.test(f), "the one-word switch is still honored");
});

test("Sentinel (Dec 10): natural-chat style, example answers, front-door value talk, and the all-set closing", () => {
  const f = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.ok(/HOW TO TALK -- LIKE A GOOD SALES-REP CHAT/.test(f), "style block present");
  assert.ok(/just a few quick questions/.test(f), "sets the expectation up front");
  assert.ok(/ONE short example answer/.test(f), "gives an example so visitors are never stuck");
  assert.ok(/front door of their business/.test(f), "front-door value talk");
  assert.ok(/Never invent statistics, rankings, guarantees/.test(f), "no made-up claims");
  assert.ok(/THE CLOSING MESSAGE/.test(f) && /certified web developer will complete their website and contact them to go over the final work/.test(f), "closing message");
  assert.ok(/Never say the website is finished, live or published/.test(f), "never claims it is built");
  // old rules still intact
  assert.ok(/ONE question at a time/.test(f) && /<<STATE>>/.test(f) && /NEVER ask for or require a hex code/.test(f));
  // the closing instruction must sit before the STATE-block rules so parsing is untouched
  assert.ok(f.indexOf("THE CLOSING MESSAGE") < f.indexOf("Known so far:"));
});

test("Sentinel closing credentials (Dec 10): only the approved facts, DesignRush link, no unverified ranking, link is safely tappable", () => {
  const f = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.ok(/made a good choice going with WebSwan/.test(f));
  assert.ok(/5 stars on Google, Yahoo and Yelp/.test(f) && /A-rated with the BBB/.test(f));
  assert.ok(/https:\/\/www\.designrush\.com\/agency\/profile\/the-webswan/.test(f));
  assert.ok(/ONLY credentials you may state/.test(f) && /never give a ranking number/.test(f));
  const prompt = f.slice(f.indexOf("THE CLOSING MESSAGE"), f.indexOf("Known so far:"));
  assert.ok(!/number 2|#2|top 20/i.test(prompt.replace(/never give a ranking number[^.]*\./i, "")), "the unverified #2 / top-20 claim is not in his words");
  const page = fs.readFileSync(new URL("../../../diy-starter/index.html", import.meta.url), "utf8");
  assert.ok(/designrush\\\.com/.test(page) && /createElement\('a'\)/.test(page), "page turns allowlisted links into real anchors");
});

test("Kobe writes email-marketing drafts (Dec 10): investigates first, compliance 3 paragraphs naming penalty AND lawsuits, hands to Eva, Eva tells Mariska", async () => {
  const { AGENTS } = await import("../team.mjs");
  const k = AGENTS.sdr.system, e = AGENTS.eva.system;
  assert.match(k, /INVESTIGATE FIRST/); assert.match(k, /Alek is retired and does NOT send email/);
  assert.match(k, /state penalty AND the lawsuits/); assert.match(k, /exactly three short paragraphs/); assert.match(k, /exactly two short paragraphs/);
  assert.match(k, /one sharp call to action|ONE sharp call to action/); assert.match(k, /Sebastien does/); assert.match(k, /\(\(ASK: Eva \|/);
  assert.match(k, /never invent a statute/i); assert.match(k, /nothing goes out without Tania pressing send/);
  assert.match(e, /DRAFTS FROM KOBE AND SEBASTIEN/); assert.match(e, /TO MARISKA:/); assert.match(e, /ready for Tania to review and send/);
  const tm = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.ok(/agent === "linda" \|\| agent === "sdr" \|\| agent === "sentinel"/.test(tm), "Kobe reads pasted websites like Sebastien does");
});

test("A refused Done click leaves a lasting note in Mariska's chat (Dec 10), not just a toast", () => {
  const tm = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  const a = tm.indexOf('if (b.action === "lead_done_grey")'), z = tm.indexOf('if (b.action === "eva_queue_add")');
  const blk = tm.slice(a, z);
  assert.ok(/const refusedNote = async/.test(blk) && /Rebecca's call was NOT scheduled/.test(blk));
  assert.equal((blk.match(/await refusedNote\(/g) || []).length, 2, "both refusal paths leave a note");
  assert.ok(/if \(!\(r && r\.ok\)\) await refusedNote/.test(blk));
});

test("Social media lives in GIPS's chat (Dec 10): jobs report to Gips, buttons + cards + pictures + Content360 data are wired, engine unchanged", async () => {
  const jobs = fs.readFileSync(new URL("../team-jobs.mjs", import.meta.url), "utf8");
  assert.match(jobs, /export const SOCIAL_CHAT = "gips"/);
  assert.equal((jobs.match(/addMessages\(SOCIAL_CHAT, \[\{ role: "agent", kind: "(weekly|blog|month|push|video|linkedin|reminder)"/g) || []).length, 7);
  assert.ok(!/addMessages\("sentinel", \[\{ role: "agent", kind: "(weekly|blog|month|push|video|linkedin|reminder)"/.test(jobs));
  assert.ok(/AGENTS\.sentinel\.system/.test(jobs), "the proven writer is unchanged");
  const bg = fs.readFileSync(new URL("../../functions/team-jobs-background.mjs", import.meta.url), "utf8");
  assert.ok(/\(tatiana\|c360\|posts\)\/\.test\(name\) \? "gips"/.test(bg));
  const tm = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.ok(/\(agent === "sentinel" \|\| agent === "gips"\) && !b\.roleplay/.test(tm), "Gips sees live Content360 data");
  assert.ok(/att\.image && \(agent === "sentinel" \|\| agent === "gips"\)/.test(tm), "a picture sent to Gips goes onto a post");
  assert.ok(/\(agent === "jimmy" \|\| agent === "gips"\) && !b\.voice/.test(tm), "Gips can start the post pictures");
  const ui = fs.readFileSync(new URL("../../../team/index.html", import.meta.url), "utf8");
  assert.ok(/^  gips: \[\["📅 Month plan"/m.test(ui) && /cur === "sentinel" \|\| cur === "gips"\) fillCards/.test(ui) && /openAgent\("gips"\)/.test(ui) && !/openAgent\("sentinel"\)/.test(ui));
  const { AGENTS } = await import("../team.mjs");
  assert.match(AGENTS.gips.system, /SOCIAL MEDIA MANAGER/); assert.match(AGENTS.gips.system, /never claim you drew something yourself/);
});

test("Rebecca's finished calls also report to Mariska (Dec 10), and the schedule stays off until Tania OKs the cost", async () => {
  const src = fs.readFileSync(new URL("../../functions/rebecca-after-call.mjs", import.meta.url), "utf8");
  assert.equal((src.match(/await tellMariska\(/g) || []).length, 3, "no-conversation, booked and talked-but-not-booked all report");
  assert.ok(/export const config = \{\};/.test(src), "still no schedule: enabling it needs Tania's yes on the weekly cost");
  const { mariskaLine } = await import("../../functions/rebecca-after-call.mjs");
  assert.match(mariskaLine({ business: "Dr. A", phone: "(555) 010-1234", campaign: "C", kind: "booked", withWhom: "Jonathan", when: "Fri 2 PM PT", email: "a@b.co" }), /appointment BOOKED with Jonathan for Fri 2 PM PT/);
  assert.match(mariskaLine({ phone: "(555) 010-1234", campaign: "C", kind: "talked" }), /no confirmed appointment yet/);
  assert.match(mariskaLine({ business: "Dr. A", campaign: "C", kind: "voicemail (no message left)" }), /no conversation/);
});

test("Agents answer Tania directly; Mariska hears about TASKS only (Dec 11), never plain conversation or spoken lines", async () => {
  const { askedForTask } = await import("../../functions/team.mjs");
  for (const q of ["how are you Eva?", "what do you think about pricing?", "thanks, that sounds good", "is that a good idea?"]) assert.equal(askedForTask(q), false, q);
  for (const q of ["draft an email to Dr. Smith", "can you check my calendar", "tell Sebastien to profile this lead", "schedule a call for Friday", "research Illinois penalties"]) assert.equal(askedForTask(q), true, q);
  const { AGENTS } = await import("../team.mjs");
  for (const k of Object.keys(AGENTS)) {
    const sys = AGENTS[k].system || "";
    if (/REPORT TO MARISKA/.test(sys)) { assert.match(sys, /ONLY WHEN TANIA NAMES HER, NEVER ON CONVERSATION OR ORDINARY TASKS/, k); assert.ok(!/REPORT TO MARISKA, EVERY TIME/.test(sys) && !/ON TASKS, NEVER ON CONVERSATION/.test(sys), k + " still has an older report-to-Mariska rule"); }
  }
  const tm = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.ok(/const isTask = askedForTask\(b\.text\) && \/\\bmariska\\b\/i\.test\(String\(b\.text \|\| ""\)\);/.test(tm) && /if \(!isTask \|\| b\.voice\) outText = outText\.slice\(0, mTo\.index\)/.test(tm));
});

test("Eva's mail (inbox, drafts, reply drafts, trash, send) goes to the business Gmail; calendar and tasks stay on the original bridge", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../team-jobs.mjs", import.meta.url), "utf8");
  assert.match(src, /export const MAIL_ACTIONS = new Set\(\["inbox", "draft", "reply_draft", "trash", "send_draft"\]\)/);
  assert.match(src, /if \(MAIL_ACTIONS\.has\(body && body\.action\)\) return callMailScript\(cal, secret, body\);/);
  for (const calAct of ["agenda", "create", "task"]) assert.ok(!/MAIL_ACTIONS = new Set\([^)]*"/.test(src) || !new RegExp('MAIL_ACTIONS = new Set\\([^)]*"' + calAct + '"').test(src), calAct + " must not move to the mail script");
});
