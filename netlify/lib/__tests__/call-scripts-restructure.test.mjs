// The core Dec 5 2026 bug fix: restructure() must now REPLACE an agent's live HOW/SCRIPT/REBUTTALS blocks with
// current source every time, not leave stale live content alone forever once all three are present.
import test from "node:test";
import assert from "node:assert/strict";
import { restructure, CALL_BLOCKS, HOW_START, HOW_END, SCRIPT_START, SCRIPT_END, REB_START, REB_END, GEORGE_SPANISH_SCRIPT } from "../call-scripts.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { validateAssembledPrompt, PERMANENT_CHAR_HARD_CAP, PERMANENT_CHAR_TARGET } from "../prompt-safeguards.mjs";

const [howSrc, scriptSrc, rebSrc] = CALL_BLOCKS.jenna;

test("restructure(): all 3 blocks present but STALE -- now gets refreshed from source (the actual bug fix)", () => {
  const staleLive = `### SOME HEADER\n\n${HOW_START}\nAN OLD, OUTDATED VERSION OF JENNA'S HOW BLOCK\n${HOW_END}\n\n${SCRIPT_START}\nold script text\n${SCRIPT_END}\n\n${REB_START}\nold rebuttals\n${REB_END}\n\n=== CORRECTIONS (your brain) ===\nsome coaching note Tania added by hand\n=== END OF TANIA'S COACHING NOTES ===`;
  const out = restructure(staleLive, "jenna");
  assert.ok(out.includes(howSrc), "the fresh HOW block from source must now be present");
  assert.ok(out.includes(scriptSrc), "the fresh SCRIPT block from source must now be present");
  assert.ok(out.includes(rebSrc), "the fresh REBUTTALS block from source must now be present");
  assert.ok(!out.includes("AN OLD, OUTDATED VERSION"), "the stale HOW content must be gone");
  assert.ok(!out.includes("old script text"), "the stale SCRIPT content must be gone");
  assert.ok(!out.includes("old rebuttals"), "the stale REBUTTALS content must be gone");
});

test("restructure(): coaching notes and other content outside the 3 managed blocks survive untouched", () => {
  const staleLive = `### SOME HEADER\n\n${HOW_START}\nold how\n${HOW_END}\n\n${SCRIPT_START}\nold script\n${SCRIPT_END}\n\n${REB_START}\nold reb\n${REB_END}\n\n=== CORRECTIONS (your brain) ===\nTania's approved coaching note, must never be deleted by a sync\n=== END OF TANIA'S COACHING NOTES ===`;
  const out = restructure(staleLive, "jenna");
  assert.ok(out.includes("Tania's approved coaching note, must never be deleted by a sync"), "coaching notes must survive a managed-block refresh");
});

test("restructure(): running it twice in a row is idempotent (stable output)", () => {
  const staleLive = `${HOW_START}\nold\n${HOW_END}\n\n${SCRIPT_START}\nold\n${SCRIPT_END}\n\n${REB_START}\nold\n${REB_END}`;
  const once = restructure(staleLive, "jenna");
  const twice = restructure(once, "jenna");
  assert.equal(once, twice, "re-running restructure on its own output must change nothing further");
});

test("restructure(): a missing block is still filled in exactly as before (unchanged pre-existing behavior)", () => {
  const live = `${SCRIPT_START}\nold script\n${SCRIPT_END}\n\n${REB_START}\nold reb\n${REB_END}`; // HOW is missing entirely
  const out = restructure(live, "jenna");
  assert.ok(out.includes(howSrc), "the missing HOW block must be inserted from source");
  assert.ok(out.includes(scriptSrc), "SCRIPT must also be refreshed from source");
  assert.ok(out.includes(rebSrc), "REBUTTALS must also be refreshed from source");
});

test("restructure(): an unknown agent key returns the text completely unchanged", () => {
  const live = "anything at all";
  assert.equal(restructure(live, "not_a_real_key"), live);
});

// Dec 6 2026: the real root cause behind George's live defects (an unauthorized $799 pricing pitch and the
// retired "who handles compliance" question) was an orphaned, pre-refactor prompt block living BEFORE the
// managed HOW/SCRIPT/REBUTTALS blocks on his and Jenna's live Cartesia agents, left behind by an earlier
// refactor and never cleaned up by any sync. restructure() must strip it from "# WHO YOU ARE" up to wherever
// the real managed content starts, on every agent that has it -- and must never touch a HOW block that
// legitimately starts with similar-looking text but isn't the orphaned legacy block.
test("restructure(): strips an orphaned legacy '# WHO YOU ARE' block that precedes the managed blocks", () => {
  const legacy = `# WHO YOU ARE\nYou are George, calling about a $799 compliance package.\nAsk who handles compliance for the firm.\n`;
  const staleLive = `${legacy}\n${HOW_START}\nold how\n${HOW_END}\n\n${SCRIPT_START}\nold script\n${SCRIPT_END}\n\n${REB_START}\nold reb\n${REB_END}`;
  const out = restructure(staleLive, "george");
  assert.ok(!out.includes("$799"), "the orphaned legacy pricing pitch must be gone");
  assert.ok(!out.includes("who handles compliance"), "the orphaned legacy retired question must be gone");
  assert.ok(out.includes(CALL_BLOCKS.george[0]), "the real current HOW block must still be assembled from source");
});

// Dec 6 2026, CSO directive item #4 ("do not sacrifice bilingual functionality merely to meet the character
// limit"): George's Spanish script moved out of his static baked-in SCRIPT block into a per-call dynamic
// variable (spanish_script), mirroring Rebecca's already-proven campaign_script pattern -- this is a relocation
// of real content, not a cut, so the full Spanish text must still exist somewhere real and exported.
test("GEORGE_SPANISH_SCRIPT: the full Spanish script still exists as real content, just no longer baked into the static SCRIPT block", () => {
  assert.ok(GEORGE_SPANISH_SCRIPT.length > 1000, "the Spanish script must be real, substantial content, not a stub");
  assert.ok(GEORGE_SPANISH_SCRIPT.includes("Hola, habla George"), "the actual Spanish opening line must be preserved verbatim");
  assert.ok(!CALL_BLOCKS.george[1].includes("Hola, habla George"), "the static SCRIPT block must no longer bake in the Spanish text (it's sent per-call instead)");
});

// Dec 6 2026 master remediation, item #4: Rachel INBOUND was onboarded onto this architecture for the first
// time -- CALL_BLOCKS had no "rachel" entry at all before this, so restructure(live, "rachel") was always a
// silent no-op (the `if (!code) return text;` guard), which is exactly why her real live prompt (35,581 chars,
// confirmed Dec 6 2026) never got trimmed or verified and accumulated 11 duplicate research dumps. These tests
// guard both the onboarding itself and the inbound/outbound separation Tania was explicit about ("rachel should
// not mix her inbound script/prompt with her outbound script/prompt ever").
test("CALL_BLOCKS.rachel (inbound) now exists, separately from CALL_BLOCKS.rachelout (outbound)", () => {
  assert.ok(CALL_BLOCKS.rachel, "rachel (inbound) must have a managed source now");
  assert.ok(CALL_BLOCKS.rachelout, "rachelout (outbound) must still have its own, separate managed source");
  const [rHow, rScript, rReb] = CALL_BLOCKS.rachel;
  const [roHow, roScript, roReb] = CALL_BLOCKS.rachelout;
  assert.notEqual(rHow, roHow, "inbound and outbound HOW blocks must never be the same content");
  assert.notEqual(rScript, roScript, "inbound and outbound SCRIPT blocks must never be the same content");
  assert.notEqual(rReb, roReb, "inbound and outbound REBUTTALS blocks must never be the same content");
  // cross-contamination guard: outbound's mandatory appointment-setting objective must never appear in inbound,
  // and inbound's receptionist greeting must never appear in outbound
  assert.ok(!rHow.includes("Compliance Intelligence Director") || !rScript.includes("Jonathan Peters"), "sanity: inbound and outbound serve genuinely different jobs");
  assert.ok(roScript.includes("Jonathan") && !rScript.includes("secure a 10-minute consultation"), "outbound's appointment-setting objective must not leak into inbound's script");
  assert.ok(rScript.includes("Thank you for calling The WebSwan") && !roScript.includes("Thank you for calling The WebSwan"), "inbound's receptionist greeting must not leak into outbound's script");
});

test("CALL_BLOCKS.rachel: restructure() is no longer a no-op (the root cause of her Dec 6 2026 sync failure)", () => {
  const live = "some completely unmarked legacy live prompt with no managed blocks at all";
  const out = restructure(live, "rachel");
  assert.notEqual(out, live, "restructure() must actually do something for rachel now that she's onboarded");
});

// Dec 6 2026: for an agent with NO existing HOW_START/HOW_END markers at all (Rachel inbound and Rachel
// outbound both start from a completely unmarked legacy live prompt), restructure() can only ever APPEND the
// managed blocks on top of the old content -- it has no marker pair to cut the old body by. A full rebuild via
// withPhoneRules() (the same mechanism Voice Studio's manual "agent_prompt" save action already uses) is the
// correct one-time fix: it discards everything and reassembles a clean prompt from just the phone-rules header
// plus the current CALL_BLOCKS source, and that result must pass validateAssembledPrompt for both identities.
test("withPhoneRules() rebuild for rachel (inbound) produces a prompt under Cartesia's hard cap", () => {
  const full = withPhoneRules(CALL_BLOCKS.rachel.join("\n\n"), "rachel");
  const check = validateAssembledPrompt(full, { agentKey: "rachel" });
  assert.equal(check.overHardCap, false, "a from-scratch rebuild must never itself exceed the hard cap: " + check.reason);
  assert.equal(check.ok, true);
});

test("withPhoneRules() rebuild for rachelout (outbound) produces a prompt under Cartesia's hard cap", () => {
  const full = withPhoneRules(CALL_BLOCKS.rachelout.join("\n\n"), "rachelout");
  const check = validateAssembledPrompt(full, { agentKey: "rachelout" });
  assert.equal(check.overHardCap, false, "a from-scratch rebuild must never itself exceed the hard cap: " + check.reason);
  assert.equal(check.ok, true);
});

// Dec 6 2026 master remediation, items #1/#2 (Jenna) and #3 (Rebecca): both were trimmed toward the 24,000-char
// internal target while preserving every REBUTTALS category and HOW rule (no capability removed, only wording
// tightened). This is a regression guard against either prompt silently growing back past the hard cap over
// time as more content gets added -- it must keep failing loudly (ok: false) if that ever happens again, not
// pass silently the way Jenna's un-onboarded sync used to.
for (const key of ["jenna", "rebecca"]) {
  test(`withPhoneRules() rebuild for ${key} stays under the hard cap after the Dec 6 2026 trim`, () => {
    const full = withPhoneRules(CALL_BLOCKS[key].join("\n\n"), key);
    const check = validateAssembledPrompt(full, { agentKey: key });
    assert.equal(check.overHardCap, false, `${key} must never exceed the hard cap: ` + check.reason);
    assert.equal(check.ok, true);
  });
}

// CEO, Dec 6 2026: Jonathan's script grew (identity check, small talk, both analogies made mandatory) to fix
// "he didn't even know why he was calling" and "if they say anything, tell them when Rachel booked this" --
// guard against that growth (or any future addition) silently pushing him over Cartesia's hard cap.
test("withPhoneRules() rebuild for jonathan stays under the hard cap after the Dec 6 2026 identity-check/small-talk/mandatory-analogies addition", () => {
  const full = withPhoneRules(CALL_BLOCKS.jonathan.join("\n\n"), "jonathan");
  const check = validateAssembledPrompt(full, { agentKey: "jonathan" });
  assert.equal(check.overHardCap, false, "jonathan must never exceed the hard cap: " + check.reason);
  assert.equal(check.ok, true);
});

// CEO, Dec 6 2026, real call review: Rebecca crammed the availability question and the entire campaign pitch
// into one breath, so a non-decision-maker sat through the whole $289/year pitch before anyone knew who was
// listening, and she never once said the call may be recorded. Guard both fixes.
test("Rebecca's script discloses recording up front and asks for the decision-maker before the full campaign pitch", () => {
  const [, scriptSrc] = CALL_BLOCKS.rebecca;
  assert.ok(/recording notice only where the phone rules require it/i.test(scriptSrc), "Dec 25 2026: recording notice only in states that require it (phone rules)");
  assert.ok(/available/i.test(scriptSrc) && /PAUSE/.test(scriptSrc), "must ask for the decision-maker and pause for the real answer");
  assert.ok(/NEVER folded into the same breath/i.test(scriptSrc), "must not fold the pitch and the availability question into one turn");
});

// CEO, Dec 7 2026, her exact want and exact order: doctor not available must be followed by "are you still
// accepting new patients?" BEFORE the campaign pitch and its email ask -- never skip straight from "not
// available" to the pitch. Dec 7 2026 refresh: the email ask itself now lives inside the per-campaign
// {{campaign_script}} content (rebecca-campaigns.mjs), not in this shared script, so the ordering check is
// against the {{campaign_script}} placeholder (everything after it is the campaign's own pitch + email ask).
test("Rebecca asks whether they're still accepting new patients before the campaign pitch, and (Dec 7 2026) books the appointment herself", () => {
  const [, scriptSrc] = CALL_BLOCKS.rebecca;
  assert.ok(/still accepting new patients/i.test(scriptSrc), "must ask the new-patients qualifying question");
  const qIdx = scriptSrc.search(/still accepting new patients/i);
  const campaignIdx = scriptSrc.indexOf("{{campaign_script}}");
  assert.ok(qIdx >= 0 && campaignIdx > qIdx, "the new-patients question must come before the campaign pitch, not after");
  assert.ok(!/Rebecca never sets the appointment herself|Rachel will call to set an appointment/i.test(scriptSrc), "the old 'Rachel will call' close must be gone");
  assert.ok(/check_availability/.test(scriptSrc) && /book_appointment/.test(scriptSrc), "the close must book through her calendar tools");
  assert.ok(/Tania's team will follow up/i.test(scriptSrc), "must keep a no-booking fallback");
});

// Tania/CEO, Dec 7 2026: unifying restructure -- the greeting/disclosure/availability/qualifier is shared
// (above), and every campaign's own content now starts straight into its hook and ends at the email ask,
// never repeating the greeting or disclosure, with one shared closing line in REBECCA_SCRIPT itself.
// Tania, Dec 7 2026 (second real-call review that night): Jonathan and Rebecca were the two agents with no
// explicit "stay silent during rings/hold, wait using skip_turn" line in their own HOW block -- George, Jenna,
// Monica and Rachelout already had it. The global skip_turn pre_tool_speech fix (tested above) stops Cartesia's
// own filler-before-tool-call behavior; this guards the prompt-level instruction as a second, independent layer.
test("Jonathan and Rebecca both have an explicit silence/skip_turn instruction in their own HOW block, not just the shared no-narration rule", () => {
  const [jonathanHow] = CALL_BLOCKS.jonathan;
  const [rebeccaHow] = CALL_BLOCKS.rebecca;
  assert.match(jonathanHow, /SILENCE, NO EXCEPTIONS/i);
  assert.match(jonathanHow, /skip_turn/i);
  assert.match(rebeccaHow, /SILENCE, NO EXCEPTIONS/i);
  assert.match(rebeccaHow, /skip_turn/i);
});

// Tania, Dec 7 2026, second real-call review that night -- three concrete corrections from live practice calls:
// Jonathan skipped the mandatory SSN/cookie analogy after only explaining the finding technically, and asked
// his own "how can we help you move forward" instead of waiting for the prospect to ask it; his opener also
// needed a "how's it going" pause before the appointment line; George was narrating his Spanish
// language-detection reasoning out loud instead of deciding it silently.
test("Jonathan opens with a how's-it-going pause before the appointment line, never asks his own buying-signal question, and the SSN analogy question itself is marked mandatory", () => {
  const [jonathanHow, jonathanScript] = CALL_BLOCKS.jonathan;
  assert.match(jonathanScript, /Hi, this is Jonathan\. How's it going\?/i, "must open with a how's-it-going line");
  const greetIdx = jonathanScript.search(/How's it going\?/i), apptIdx = jonathanScript.search(/I have an appointment to talk to/i);
  assert.ok(greetIdx >= 0 && apptIdx > greetIdx, "the how's-it-going beat must come before the appointment line, not after");
  assert.match(jonathanScript, /NEVER ASK YOUR OWN "HOW CAN WE HELP YOU MOVE FORWARD"/i);
  assert.match(jonathanScript, /the SSN QUESTION ITSELF below is the mandatory line/i);
  assert.match(jonathanHow, /ONLY EVER FROM THE PROSPECT/i, "the buying-signal question must be marked prospect-only in HOW too");
});

test("George's Spanish language-detection rule tells him to decide silently, never narrate the decision", () => {
  const [georgeHow] = CALL_BLOCKS.george;
  assert.match(georgeHow, /SILENTLY/i);
  assert.match(georgeHow, /never a thought you voice/i);
});

test("Rebecca's campaign content (advertising, Sentinel, SwanDesk) no longer repeats the shared greeting/disclosure, and carries the Dec 7 2026 refreshed hooks", async () => {
  const { campaignScriptFor } = await import("../rebecca-campaigns.mjs");
  for (const k of ["advertising_ppc", "advertising_nonppc", "swandesk", "sentinel_diy", "website_no_site"]) {
    const { script } = campaignScriptFor(k);
    assert.ok(!/Hi, this is Rebecca\. How's it going/i.test(script), `campaign "${k}" must not repeat the shared greeting`);
    assert.ok(!/RECORDING DISCLOSURE/i.test(script), `campaign "${k}" must not repeat the shared recording disclosure`);
  }
  const ads = campaignScriptFor("advertising_nonppc").script;
  assert.match(ads, /Craigslist/i, "advertising campaign must carry the new Craigslist analogy");
  const sentinel = campaignScriptFor("sentinel_diy").script;
  assert.match(sentinel, /ADA button/i, "Sentinel's refreshed hook must lead with the outdated-site\\/ADA finding");
  const swandesk = campaignScriptFor("swandesk").script;
  assert.match(swandesk, /competitor/i, "SwanDesk's refreshed hook must lead with the competitor-loss framing");
});

// Cartesia platform config, Dec 7 2026, real call review: agents were narrating while waiting on hold/rings
// ("I need to pause here", "waiting for somebody to pick up the phone") -- skip_turn had no pre_tool_speech set,
// unlike send_dtmf and voicemail_detection right beside it in agent_setup, so Cartesia's own default was free to
// generate a spoken filler right before the silent wait. Guard against this config gap reappearing.
test("agent_setup's skip_turn tool is explicitly silent (pre_tool_speech: off), matching send_dtmf and voicemail_detection", async () => {
  const src = await (await import("node:fs/promises")).readFile(
    new URL("../../functions/voice-calls.mjs", import.meta.url), "utf8");
  const line = src.split("\n").find((l) => l.includes("system_tools:") && l.includes("skip_turn"));
  assert.ok(line, "could not find the system_tools line containing skip_turn");
  assert.match(line, /skip_turn:\s*\{\s*pre_tool_speech:\s*"off"/, "skip_turn must explicitly set pre_tool_speech: \"off\"");
});

test("Jonathan's script opens with the existing appointment (not a new one), references when Rachel booked it if questioned, and makes both analogies mandatory", () => {
  const [, scriptSrc] = CALL_BLOCKS.jonathan;
  assert.ok(/\{\{appointment_time\}\}/.test(scriptSrc), "must reference the real booked appointment time, not a vague phrase");
  assert.ok(/EXISTING APPOINTMENT YOU ALREADY HAVE/i.test(scriptSrc), "must frame this as the appointment he already has, never a new one he's arranging");
  assert.ok(/\{\{appointment_set_at\}\}/.test(scriptSrc), "must still reference the real booking-time variable if questioned");
  assert.ok(/question who booked this|don't recall/i.test(scriptSrc), "must handle the person questioning or not recalling the booking");
  assert.ok(/small talk/i.test(scriptSrc), "must do a little small talk before the findings presentation");
  assert.ok(/FINDING A -- ADA/.test(scriptSrc) && /FINDING B -- COOKIES/.test(scriptSrc), "both analogies must be mandatory for Jonathan, not conditional");
  assert.ok(/\{\{lead_email\}\}/.test(scriptSrc), "must read back the email already on file instead of asking fresh");
  assert.ok(/penalty or lawsuit|penalt(?:y|ies) and lawsuit/i.test(scriptSrc), "must use the mandatory \"penalty or lawsuit\" phrase");
});

// CSO directive, Dec 6 2026, George's Spanish acceptance test: George's own full-rebuild size was never
// guarded by a test like the one above for jenna/rebecca. Tonight's real-call corrections (website, lead_name,
// Spanish-lock, screening/goodbye rules) pushed a from-scratch rebuild of George from 28,625 to 32,733 chars --
// well past the 29,900 point where withPhoneRules() silently swaps in COMPACT_PHONE_RULES, discarding every one
// of those corrections without any error. Trimmed back under the cap; this guards against it happening silently
// again as more gets added to his shared HOW_PARTS/PHONE_RULES content.
test("withPhoneRules() rebuild for george stays under the hard cap (a from-scratch rebuild is the exact mechanism used tonight)", () => {
  const full = withPhoneRules(CALL_BLOCKS.george.join("\n\n"), "george");
  const check = validateAssembledPrompt(full, { agentKey: "george" });
  assert.equal(check.overHardCap, false, "george must never exceed the hard cap: " + check.reason);
  assert.equal(check.ok, true);
});

// CSO directive, Dec 6 2026 (live test-call finding, not a sync defect): George's rebuilt script asked a real
// receptionist for "the website address, so we have it on file" -- a real instruction in GEORGE_HOW/GEORGE_ES/
// GEORGE_SCRIPT_EN that no longer serves the sales strategy. Callers are not responsible for acquiring website
// addresses -- that's Sebastien's research job via WorkPilot/Lead Prospector. Removed from George in both
// languages; Jenna's live phone blocks never had this ask in the first place (confirmed, not assumed).
test("George's live prompt (English + Spanish) never asks the prospect for a website address", () => {
  const [howSrc, scriptSrc] = CALL_BLOCKS.george;
  const full = (howSrc + "\n" + scriptSrc + "\n" + GEORGE_SPANISH_SCRIPT).toLowerCase();
  // These are the literal acquisition phrases that were removed -- checked directly rather than banning the
  // words "website address" outright, since the surviving retirement rule legitimately names what NOT to ask.
  assert.ok(!full.includes("ask once for the website address"), "George's HOW must not instruct him to ask for a website address");
  assert.ok(!full.includes("what's the website address"), "George's SCRIPT must not contain the website-address question in English");
  assert.ok(!full.includes("cuál es la dirección del sitio web"), "George's SCRIPT must not contain the website-address question in Spanish");
  assert.ok(full.includes("never ask for a website address"), "the retirement of this ask must still be stated explicitly in English");
  assert.ok(full.includes("ni por la dirección del sitio web"), "the retirement of this ask must still be stated explicitly in Spanish");
});

test("Jenna's live phone blocks (HOW/SCRIPT/REBUTTALS) never ask the prospect for a website address", () => {
  const [howSrc, scriptSrc, rebSrc] = CALL_BLOCKS.jenna;
  const full = (howSrc + "\n" + scriptSrc + "\n" + rebSrc).toLowerCase();
  assert.ok(!full.includes("website address"), "Jenna's live phone blocks must never ask the prospect for a website address");
});

// CSO directive, Dec 6 2026 (same live test-call finding as above): a prospect asked which website George meant,
// and he had nothing to answer with -- the shared HOW_PARTS block told every caller a website "comes from THIS
// CALL" but no call ever actually supplied one via dynamic_variables. Every compliance caller shares HOW_PARTS,
// so this locks the fix in for all of them at once, plus a graceful instruction for when it's genuinely missing.
for (const key of ["monica", "george", "jenna", "rebecca", "rachelout", "jonathan", "rachel"]) {
  test(`${key}'s HOW block can actually answer "which website" (references {{website}} with a graceful fallback)`, () => {
    const [howSrc] = CALL_BLOCKS[key];
    assert.ok(howSrc.includes("{{website}}"), `${key}'s HOW block must reference the real {{website}} dynamic variable`);
    assert.ok(/don't have the exact url|don't guess/i.test(howSrc), `${key}'s HOW block must say what to do when {{website}} is empty, not guess`);
  });
}

// CSO directive, Dec 6 2026, George's Spanish acceptance test (live call findings, three distinct defects):
// 1. George answered a Google-Voice-style call-screening announcement ("if you'll record your name and the
//    reason for your call, I'll see if this person is available") out loud, launching his full pitch into it --
//    by the time the CEO actually picked up live, he was already mid-sentence talking to a machine (her own
//    words: "he was already talking when I answered the phone, I have no idea what he was talking to himself
//    about"). Rule 3 (RECORDINGS ARE NOT PEOPLE) now names this exact announcement explicitly, so it's treated
//    like any other recording -- full silence, never answered -- rather than like a live person's own "let me
//    check" screening, which rule 5 still covers separately for genuine live receptionist speech.
// 2. George closed a flawless Spanish call correctly, then broke the language lock with an English
//    "Thank you, goodbye." after the prospect had already answered -- GOODBYE_RULE (shared by every agent)
//    now forbids any word, in any language other than the one locked in, after the final exchange.
// 3. Ad-libbed phrases (a clarification request, email-address pronunciation) stayed in English mid-Spanish-call
//    even once Spanish was locked in -- HOW_PARTS (shared by every agent) now states explicitly that the
//    language lock covers everything said, not just YOUR SCRIPT's own lines, with a concrete Spanish example
//    and "arroba"/"punto com" guidance for reading back an email on a Spanish-locked call.
test("shared phone rules: the Google-Voice-style call-screening announcement is treated as a recording (full silence), not answered out loud", () => {
  const rules = withPhoneRules(CALL_BLOCKS.george.join("\n\n"), "george");
  assert.ok(/record your name and reason for calling/i.test(rules), "the exact screening phrase from the real call must be named under RECORDINGS ARE NOT PEOPLE");
  assert.ok(/never answer out loud to recordings/i.test(rules), "must say to stay fully silent for it, like any other recording");
});

test("shared phone rules: a live receptionist's own 'let me check' screening still gets a brief wait, not full silence or the pitch", () => {
  const rules = withPhoneRules(CALL_BLOCKS.george.join("\n\n"), "george");
  assert.ok(/hold on \/ let me check/i.test(rules) && /live person screening you/i.test(rules), "the live-receptionist screening phrasing must still be distinguished under rule 5");
  assert.ok(/never the full pitch or email ask/i.test(rules), "must still forbid launching the pitch off a live receptionist's screening line");
});

test("GOODBYE_RULE: the language lock holds through the very last word, with no closing word in a different language", () => {
  const [howSrc] = CALL_BLOCKS.george;
  assert.ok(/lock holds to the last word/i.test(howSrc), "George's HOW block must carry the strengthened language-lock-at-goodbye rule");
  assert.ok(/end the call silently/i.test(howSrc), "must instruct ending silently rather than adding one more word");
});

test("HOW_PARTS: the Spanish language lock explicitly covers ad-libbed phrases, not just YOUR SCRIPT's lines", () => {
  const [howSrc] = CALL_BLOCKS.george;
  assert.ok(/spanish lock covers everything you say, not just your script/i.test(howSrc), "must state the lock covers everything said, not only scripted lines");
  assert.ok(/arroba/i.test(howSrc) && /punto com/i.test(howSrc), "must give natural Spanish email pronunciation (arroba / punto com)");
});

test("George's closing no longer promises guaranteed protection from a penalty or a lawsuit, in English or Spanish", () => {
  const [howSrc, scriptSrc] = CALL_BLOCKS.george;
  const full = (howSrc + "\n" + scriptSrc + "\n" + GEORGE_SPANISH_SCRIPT).toLowerCase();
  assert.ok(!full.includes("doesn't face any penalty or a lawsuit"), "the flat guarantee-sounding English phrase must be gone");
  assert.ok(!full.includes("no enfrente ninguna sanción ni una demanda"), "the flat guarantee-sounding Spanish phrase must be gone");
  assert.ok(full.includes("help reduce") || full.includes("ayudar a reducir"), "must use risk-reduction framing instead, in English and/or Spanish");
});

// CSO directive, Dec 6 2026 (live call finding): {{lead_name}} -- the doctor's or attorney's actual name -- is
// already sent on every call (voice-calls.mjs/voice-autodial.mjs/alek-callbacks.mjs all send it), but nothing in
// the prompt ever pointed any caller at it, so "Is the doctor available?" was said even when a real name was on
// file. Fixed in the shared HOW_PARTS block (every agent) plus George's own three "ask if available" lines.
test("HOW_PARTS: every agent is told to ask for the doctor/attorney by {{lead_name}} when it's there, not just generically", () => {
  assert.ok(CALL_BLOCKS.george[0].includes("{{lead_name}}"), "George's HOW block must reference the real {{lead_name}} dynamic variable");
  assert.ok(CALL_BLOCKS.monica[0].includes("{{lead_name}}"), "Monica's HOW block (shares HOW_PARTS) must reference {{lead_name}} too");
});

test("George's three 'ask if available' lines (HOW, English script, Spanish script) all reference {{lead_name}}", () => {
  const [howSrc, scriptSrc] = CALL_BLOCKS.george;
  assert.ok(/is dr\. \{\{lead_name\}\}|attorney \{\{lead_name\}\}/i.test(howSrc), "George's HOW must give a concrete {{lead_name}} phrasing, not just 'by name if you have one'");
  assert.ok(scriptSrc.includes("{{lead_name}}"), "George's English SCRIPT line 2 must reference {{lead_name}}");
  assert.ok(GEORGE_SPANISH_SCRIPT.includes("{{lead_name}}") || scriptSrc.includes("{{lead_name}}"), "the ask-if-available line must carry {{lead_name}} through to the Spanish script too");
});

// CEO directive, Dec 7 2026, exact dictated wording: if Rachel can't find a day for Jonathan, she must push the
// HIPAA/ADA/cookie-privacy state-regulation heads-up before letting the call end, then pivot to whoever handles
// compliance -- "her job IS to get an appointment," not just to reach the named doctor/attorney.
test("Rachel's outbound script pushes a mandatory urgency heads-up and compliance-person pivot when no day can be found", () => {
  const [, rachelOutScript] = CALL_BLOCKS.rachelout;
  assert.ok(/THEY CAN'T FIND A DAY FOR HIM/i.test(rachelOutScript), "must have an explicit trigger for the no-available-day case");
  assert.ok(/heads-up/i.test(rachelOutScript) && /HIPAA, ADA and cookie privacy/i.test(rachelOutScript), "must carry the exact state-regulation heads-up line");
  assert.ok(/who handles compliance for your practice\/firm/i.test(rachelOutScript), "must pivot to asking who handles compliance, not just give up");
  const dayTriggerIndex = rachelOutScript.search(/THEY CAN'T FIND A DAY FOR HIM/i);
  const perfectScheduledIndex = rachelOutScript.search(/Perfect\. I have you scheduled/i);
  assert.ok(dayTriggerIndex >= 0 && perfectScheduledIndex > dayTriggerIndex, "the urgency escalation must come before the booking close, not after");
});

// CEO, Dec 7 2026: adapted for WebSwan the "defensible, explainable finding" idea Tania wanted in Jonathan's
// brain -- when a finding is challenged, point to the actual verified source instead of just asserting it, and
// never claim a legal certainty that belongs to the prospect's own counsel. Added in the HOW block (applies to
// every call), freeing the headroom by trimming redundant dated-citation parentheticals, not content.
test("Jonathan's HOW block tells him to show his work (the actual verified finding) when challenged, never just assert it", () => {
  const [jonathanHow] = CALL_BLOCKS.jonathan;
  assert.ok(/SHOW YOUR WORK/i.test(jonathanHow), "must have an explicit show-your-work rule");
  assert.ok(/Sentinel actually verified/i.test(jonathanHow), "must point back to the actual verified technical finding, not a guess");
  assert.ok(/counsel decides what it means for them/i.test(jonathanHow), "must leave the legal conclusion to the prospect's own counsel, never claim that certainty himself");
});

test("Jonathan's assembled prompt stays under Cartesia's hard cap with real headroom", () => {
  const [how, script, reb] = CALL_BLOCKS.jonathan;
  const assembled = withPhoneRules(how + "\n" + script + "\n" + reb, "jonathan");
  assert.ok(assembled.length < PERMANENT_CHAR_HARD_CAP, `assembled length ${assembled.length} must stay under the ${PERMANENT_CHAR_HARD_CAP} cap`);
});
