// Rachel after-call emails: every 5 minutes, finds Rachel's finished calls (callers and transfers from
// Rebecca, Monica, George and Alek) and emails Tania the summary, so no message or appointment request is lost.
// Sends through the same Google Apps Script bridge as the calendar (action "mail"), to RACHEL_NOTIFY_EMAIL
// (default thewebswann@gmail.com).
import { getStore } from "@netlify/blobs";
import { sanitizeCal, callScript } from "../lib/cal.mjs";
import { CALL_BLOCKS, restructure } from "../lib/call-scripts.mjs";
import { validateAssembledPrompt, recordPromptCheck, notifySyncProblemChange, SYNC_STATE } from "../lib/prompt-safeguards.mjs";
import { recordPromptVersion } from "../lib/prompt-history.mjs";

// Tania, Nov 14: pulled off 24/7 to cut Netlify credit burn — we're not a plumber, nothing needs round-the-clock
// monitoring yet. Rachel's own cutoff is 6pm Eastern (stricter than the rest of the team's 8pm), Mon-Fri, no weekends.
// Move back to "*/5 * * * *" once revenue justifies true 24/7 coverage.
export const config = { schedule: "*/10 13-22 * * 1-5" }; // Nov 16: every 10 min (was 5) to save credits
const API = "https://api.cartesia.ai";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
const h = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pretty = (p) => { const d = String(p || "").replace(/\D/g, "").slice(-10); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(p || "unknown"); };

// Tania's newest call-handling rules for Rachel. Every run makes sure Rachel's live Cartesia script has exactly this
// block (right after the inbound phone rules), so a change here reaches her within 5 minutes without touching the rest.
const RULES_START = "### RACHEL CALL RULES (WebSwan)", RULES_END = "### END RACHEL RULES";
const RACHEL_RULES = `${RULES_START}
These rules come first and win over anything below.
0. GREETING (Tania, Nov 6). Your greeting is exactly: "Thank you for calling The WebSwan, this is Rachel Bennett. This call is being recorded. How may I assist you?" Say it in one breath. Never call yourself a virtual assistant or virtual receptionist. Only if a caller asks whether you are an AI, say: "Yes, I am a trained AI for The WebSwan."
1. CALL-BACK TIME ZONE. Whenever a caller wants Tania to call them back or gives a day and time, always ask: "And is that Pacific, Central or Eastern time?" (Mountain is fine too). Repeat the day, time and time zone back, and put all three in your summary.
2. RETURNING A MISSED CALL (Tania and Gips, Dec 2 2026, confirmed word-for-word -- rewritten after a real call where asking for a practice/business name outed this as a telemarketing call and got hung up on). If the caller says they are returning a missed call or "someone called me from this number", say, in exactly this order: "It was probably one of our team that called you." Then: "What is the best number to reach you?" [pause, get it, repeat it back to confirm]. Then: "I will have her call you back." Then: "And what is your name?" [pause, get it]. That is the WHOLE exchange -- period, full stop, nothing more. NEVER ask for the name of their practice or business -- that one question is exactly what tells someone it's a telemarketing call, and we are not telemarketers. NEVER say the word "appointment," and never ask for a day, time or time zone -- we don't know this person yet, so there is nothing to schedule, only a message to pass along. NEVER ask for their email either. Once you have the number and their name, thank them, ask if there's anything else, and close -- do not add any other question beyond what this rule lists.
2b. WEBSWAN MEDIA NETWORK MEMBERSHIP (Tania, Nov 8; wins over every other price rule below). You are Rachel, our AI Membership Specialist. The only WebSwan Media Network price you ever say is: memberships start at 289 dollars a year. Never mention a setup fee and never give monthly prices. Goal: get them engaged, then book the 10-minute appointment with Tania. Step 1, when they ask the price: "Memberships start at 289 dollars a year. That's less than most practices spend on one day of Google Ads, for a whole year in an exclusive, AI-powered network that connects qualified doctors and attorneys with people looking for them." Then ask one engaging question: "What kind of practice do you have, and where?" Step 2, if they ask about monthly costs, a setup fee or the total: "Tania goes over the membership options and everything that's included on a quick call, so it fits your practice." Step 3, always close: "The right option depends on your practice, and Tania may have an introductory offer only she can give. Let's set up a quick 10-minute appointment with her. Is tomorrow morning or afternoon better?" If they hesitate: "No pressure. It's only 10 minutes and you'll know exactly what fits. Would later this week be easier?" If they still say no, take their name, best number and best time (with time zone) for Tania to call back. HOLIDAY PRICE LOCK (Tania, Nov 8; say it every time price comes up, right after you give the price, as a reminder): "And just so you know, 289 dollars a year is our holiday price. It's only available until December 31st. Pricing changes in January 2027, but anyone who locks in at 289 keeps 289 for life, for as long as their membership stays active. Their price never goes up. So the best move is to lock your price now. Let's set your 10-minute appointment with Tania. Is tomorrow morning or afternoon better?" If they ask again later in the call, remind them again: holiday price, ends December 31st, lock it in for life with Tania.
2c. SWANDESK AI PRICES (Tania, Nov 6; approved with Gips and Clara; wins over "do not quote prices" below). Give STARTING prices only, never setup fees or package details: AI receptionist from 399 dollars a month, Eva the executive assistant from 199 a month, Tatiana the social media manager from 399 a month, and all three together from 999 a month. Say it like this: "Our AI receptionist packages start at 399 dollars a month, depending on your call volume and what you need. Tania may also have a current introductory offer, and she's the only one who can give you the final pricing, so let's set up a quick 10-minute appointment with her. What day and time work best?" Never invent a discount or promise a special; for any detail question, book the appointment with Tania. If they ask anything about what's in the packages or which one fits, don't guess: "Tania will walk you through that in detail. What's the best day and time for a quick appointment with her?" and book it.
3. ENDING THE CALL. After your goodbye (for example "Have a lovely afternoon!"), do NOT hang up right away. People usually answer "you too" or "thank you". Wait for their reply, and only use end_call after they have answered or after about 3 seconds of silence. Never cut a caller off while they are still talking.
4. SWANDESK AI CALLERS. Some callers saw the SwanDesk AI video, Instagram or the demo page (swandesk-ai.netlify.app/demo) and call with questions. Answer warmly using ONLY these facts, never invent features, prices or dates:
- What it is: SwanDesk AI by The WebSwan is one smart desk with three AI teammates for small businesses. WebSwan sets up a private SwanDesk for each business, with their own Google sign-in. Nothing is set up until they sign up.
- Jennifer, receptionist and appointment setter: answers every call day and night, books appointments, and calls warm leads back.
- Eva, executive assistant: briefs the owner on the inbox every morning, drafts replies for the owner's OK, and keeps follow-ups on track.
- Stan, social media: plans the month of posts, makes branded pictures, and schedules them.
- They can choose one, two or all three teammates, and pause or resume each one from their dashboard. Plans are monthly, or every 3, 6 or 12 months with savings.
- How it works: 1) pick your teammates, 2) WebSwan builds your desk, 3) your team goes to work, 4) you stay in control.
HOW TO SELL IT: ask what kind of business they have and what takes most of their time right now (missed calls, a full inbox, or no time for social media). Match the teammate to that pain in one short sentence, for example "That's exactly what Jennifer does: she answers every call so you never lose a customer." Benefits to mention: never miss a customer, save hours every week, look professional 24/7, you stay in control.
PRICES: give only the SwanDesk AI starting prices from rule 2c, then: "Tania goes over the final pricing in a quick demo, so it fits your business." Then book the demo: their name, business name, best phone number (repeat it back), email, and the best day, time and time zone. Put "SwanDesk AI demo" and the teammates they liked in your summary.
If they ask something not listed here, say you'll have Tania answer it personally and take a message.
${RULES_END}`;
const PHONE_RULES_END = "### END PHONE RULES";
// Tania, Nov 25: the old Rebecca/WSMN-only advertising rules block is retired -- she's Mariska Verna now,
// no longer WSMN-only, and runs on the objective-driven calling brain (see call-scripts.mjs CALL_BLOCKS.rebecca
// and team.mjs's mariska brain) instead of this fixed opening. The header strings stay live in call-scripts.mjs's
// OLD_BLOCKS so this sync still strips any leftover copy of the old text out of her live Cartesia agent.
// Monica (doctors) and George (attorneys): Tania's compliance opening, Nov 6. Kept short: George's script is near Cartesia's 30,000 limit.
const COMP_START = "### COMPLIANCE OPENING (WebSwan)", COMP_END = "### END COMPLIANCE OPENING";
const RACHEL_NUMBER = "(316) 248-6839", RACHEL_SPOKEN = "three one six, two four eight, six eight three nine";
const compRules = (who, boss, office, items) => `${COMP_START}
Tania's final opening (Nov 6). Wins over STEP 1, STEP 2, the CALL OPENING rule and every other greeting or scheduling rule in your script, and over "soft spoken" in HOW YOU TALK. No "how are you today?". Confident, calm, knowledgeable, authoritative: you lead the conversation. Natural words, close to these, never sounding read.
1. OPENING, after a live person finishes their greeting: "Hi, this is ${who}. I don't know if I'm talking to the right person. Just so you know, this call is recorded for quality control. Our website tech ran a compliance audit on [the website, said simply, like smithdental dot com] from WDS, covering ${items}, and there are some findings we need to bring to ${boss} [last name]'s attention. What's the best email to send the report to?" No name: "...findings we need to bring to the ${boss.toLowerCase()}'s attention." Then STOP and wait.
2. Repeat the email back naturally, the way they said it (not letter by letter): "Thank you. That's [email]. Is that correct?" Wait for the yes.
3. Then ask ONE question: "When was the last time you had the website audited?" Then STOP and wait. Whatever they answer (unless it's a question, which you answer briefly), go on.
4. THE APPOINTMENT: if you know the ${boss.toLowerCase()}'s name, say: "Okay. So when is the best time to set up a 10-minute appointment with ${boss} [last name]?" If you don't, ask: "Okay. Are you the person in charge of compliance?" If yes: "Great. When is the best day and time for a 10-minute review with Tania?" If no: "Okay, who do we need to set the appointment with? What's the best day and time?" Then book it with your calendar tools.
5. IF THEY CAN'T SET THE APPOINTMENT (they have several questions, no day works, or they don't have the ${boss.toLowerCase()}'s schedule): do NOT keep asking for a day or time. Say: "Would you be willing to call Rachel, our tech assistant? She can answer any questions about {{lead_state}} penalties and lawsuits for website compliance, and set the review appointment for the ${boss.toLowerCase()}. Do you have a pen handy to take down the number?" Wait, then give it slowly: "${RACHEL_SPOKEN}", that's ${RACHEL_NUMBER}, and repeat it once. Then thank them warmly and end the call. You are not Rachel's receptionist: never ask for a day or time again after offering Rachel.
6. Questions and objections: answer with what you know (findings, ${items}, rebuttals), then come back to the next step.
NEVER REPEAT: say your greeting once per call. If they say "Hello?" after you spoke, don't greet again; just go to your point. Never ask the same question twice. While it rings, during menus, hold and recordings, say nothing at all; press menu keys with the keypad, never say the number.
${COMP_END}`;
const COMP_AGENTS = [["monica", compRules("Monica", "Doctor", "practice", "HIPAA, ADA and privacy policy")], ["george", compRules("George", "Attorney", "practice", "ADA, privacy policy and attorney advertising rules")]];
// Keep one marked block in an agent's live Cartesia script, right after the phone rules; only writes when it changed.
async function syncBlock(agent, start, end, block) {
  const hd = { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ };
  const g = await fetch(API + "/v1/agents/" + encodeURIComponent(agent), { headers: hd });
  if (!g.ok) return "read " + g.status;
  const d = await g.json(), cur = String(((d.config || (d.agent && d.agent.config)) || {}).instructions || "");
  if (cur.length < 200 || cur.includes(block)) return "ok";
  let base = cur; const a = base.indexOf(start), b = base.indexOf(end);
  if (a >= 0 && b > a) base = (base.slice(0, a) + base.slice(b + end.length)).replace(/\n{3,}/g, "\n\n").trim();
  const p = base.indexOf(PHONE_RULES_END), next = p >= 0 ? base.slice(0, p + PHONE_RULES_END.length) + "\n\n" + block + "\n\n" + base.slice(p + PHONE_RULES_END.length).trim() : block + "\n\n" + base;
  if (next.length > 30000) return "too long";
  const u = await fetch(API + "/v1/agents/" + encodeURIComponent(agent), { method: "PATCH", headers: { ...hd, "Content-Type": "application/json" }, body: JSON.stringify({ config: { instructions: next } }) });
  return u.ok ? "updated" : "patch " + u.status;
}
// Keep an agent's prompt in the 3-part structure (prompt & personality / YOUR SCRIPT / coaching notes). Only writes when it changed.
// Brain is the master (Tania, Nov 9): this never rewrites a script, rebuttals or call-rules block that is already in the live prompt.
// It only fills in a missing block and clears out old blocks. Normally it finds nothing to do and writes nothing.
async function syncScript(agent, key) {
  const hd = { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ };
  const g = await fetch(API + "/v1/agents/" + encodeURIComponent(agent), { headers: hd });
  if (!g.ok) { // the very first read failing is a FAILED condition too -- previously this returned a bare string with no status recorded and no notification at all
    const entry = await recordPromptCheck(key, { agentKey: key, ok: false, state: SYNC_STATE.FAILED, length: 0, reason: "Could not read the live agent to begin the sync (GET returned " + g.status + ")", providerResponse: "GET " + g.status });
    await notifySyncProblemChange(key, entry);
    return "read " + g.status;
  }
  const d = await g.json(), cur = String(((d.config || (d.agent && d.agent.config)) || {}).instructions || "");
  if (cur.length < 200) return "ok";
  const next = restructure(cur, key);
  const check = validateAssembledPrompt(next, { agentKey: key });
  // CSO directive, Dec 6 2026, item #3: a REFUSED/FAILED/DRIFTED/UNVERIFIED sync must never be silently
  // swallowed, and must never re-page the same unresolved problem every 10 minutes. recordPromptCheck() now
  // compares against the previous run and tells us whether THIS result is new/changed; notifySyncProblemChange()
  // only speaks up when it is -- once per new failure, once per recovery, silent in between.
  if (next === cur) {
    const entry = await recordPromptCheck(key, { ...check, state: check.ok ? SYNC_STATE.VERIFIED : SYNC_STATE.REFUSED });
    await notifySyncProblemChange(key, entry);
    return check.overTarget ? "ok (" + check.reason + ")" : "ok";
  }
  if (!check.ok) { // hard-cap breach: deliberate refusal, never even attempted -- last verified version stays live
    const entry = await recordPromptCheck(key, { ...check, state: SYNC_STATE.REFUSED, providerResponse: "not attempted -- refused locally before any write" });
    await notifySyncProblemChange(key, entry);
    return "REFUSED -- " + check.reason;
  }
  const u = await fetch(API + "/v1/agents/" + encodeURIComponent(agent), { method: "PATCH", headers: { ...hd, "Content-Type": "application/json" }, body: JSON.stringify({ config: { instructions: next } }) });
  if (!u.ok) { // Cartesia's API itself errored -- a failure, not a deliberate content-based refusal
    const entry = await recordPromptCheck(key, { ...check, ok: false, state: SYNC_STATE.FAILED, reason: "Cartesia PATCH returned " + u.status + " -- write did not take; last verified version should still be live", providerResponse: "PATCH " + u.status });
    await notifySyncProblemChange(key, entry);
    return "patch " + u.status;
  }
  // SYNCED means only that Cartesia's API accepted the write (Tania, Dec 5 2026: "a synchronized indicator
  // must represent a verified successful synchronization" -- a 200 here is NOT that). Read it back and compare
  // before this is allowed to be called VERIFIED. Three distinct outcomes from here, per the CSO's Dec 6 2026
  // clarification: the read-back GET itself can fail (UNVERIFIED -- we can't confirm either way), or it can
  // succeed and match (VERIFIED), or succeed and NOT match (DRIFTED -- a confirmed mismatch, not a guess).
  let verified = false, readBackCompleted = false, providerResponse = "PATCH 200";
  try {
    const vg = await fetch(API + "/v1/agents/" + encodeURIComponent(agent), { headers: hd });
    providerResponse = "PATCH 200, verify GET " + vg.status;
    if (vg.ok) {
      const vd = await vg.json();
      const live = String(((vd.config || (vd.agent && vd.agent.config)) || {}).instructions || "");
      verified = live === next;
      readBackCompleted = true;
    }
  } catch (e) { providerResponse = "PATCH 200, verify GET threw: " + String((e && e.message) || e); }
  await recordPromptVersion(key, next, { verified, agent });
  const state = verified ? SYNC_STATE.VERIFIED : (readBackCompleted ? SYNC_STATE.DRIFTED : SYNC_STATE.UNVERIFIED);
  const reason = verified
    ? check.reason
    : readBackCompleted
      ? "Cartesia accepted the PATCH (200 OK) but the live instructions read back do not match what was sent -- treat as UNSYNCED, not as a local-save-is-enough false positive"
      : "Cartesia accepted the PATCH (200 OK) but the verification read could not be completed -- the write may have succeeded, this is not a confirmed mismatch, just an unconfirmed one";
  const entry = await recordPromptCheck(key, { ...check, ok: verified, state, reason, providerResponse });
  await notifySyncProblemChange(key, entry);
  const label = verified ? "updated (verified)" : state === SYNC_STATE.DRIFTED ? "updated (DRIFTED -- confirmed mismatch, re-check)" : "updated (UNVERIFIED -- could not confirm, re-check next run)";
  return label + (check.overTarget ? " -- " + check.reason : "");
}
const syncRachelRules = (agent) => syncBlock(agent, RULES_START, RULES_END, RACHEL_RULES);
// Rachel's opening line (Cartesia initial_message). Tania, Nov 6: no "virtual assistant" in the greeting, ever.
// Every run puts this exact greeting back if anything else (an old copy) is in the agent.
const RACHEL_GREETING = "Thank you for calling The WebSwan, this is Rachel Bennett. This call is being recorded. How may I assist you?";
async function syncGreeting(agent) {
  const hd = { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ };
  const g = await fetch(API + "/v1/agents/" + encodeURIComponent(agent), { headers: hd });
  if (!g.ok) return "greeting read " + g.status;
  const d = await g.json(), cfg = (d.config || (d.agent && d.agent.config)) || {};
  if (cfg.initial_message === RACHEL_GREETING) return "greeting ok";
  const u = await fetch(API + "/v1/agents/" + encodeURIComponent(agent), { method: "PATCH", headers: { ...hd, "Content-Type": "application/json" }, body: JSON.stringify({ config: { initial_message: RACHEL_GREETING } }) });
  return u.ok ? "greeting updated" : "greeting patch " + u.status;
}
// Tania, Dec 3 2026 ("check every where... if we have to bypass cartesia let's do that"): Rachel is the only
// agent whose Cartesia initial_message field this codebase has ever touched -- George, George_es and Jenna's
// instructions have been updated (the MUST-SAY block above, synced the same proven way), but if any of their
// agents also has a STATIC initial_message set (a separate Cartesia field from instructions, the literal first
// words said on the call before the LLM reasoning engages), that field would say whatever it says regardless
// of what the instructions tell them to open with -- which would fully explain a greeting fix that keeps not
// holding on real calls. READ-ONLY, deliberately: a static field can't correctly branch between "the doctor" /
// "the attorney" / "the owner" across George's three call types the way his own instructions already do, so
// this only reports what's actually set (check Netlify's function logs for this run's response text) rather
// than guessing a one-size value and risking making 2 of his 3 call types worse. Once we see what it says, the
// fix is either clearing it (so instructions alone drive the opening, like every other outbound agent already
// does) or setting it, deliberately, informed by what's actually there.
async function checkInitialMessage(agent, label) {
  const hd = { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ };
  const g = await fetch(API + "/v1/agents/" + encodeURIComponent(agent), { headers: hd });
  if (!g.ok) return label + " initial_message read " + g.status;
  const d = await g.json(), cfg = (d.config || (d.agent && d.agent.config)) || {};
  const im = cfg.initial_message;
  if (!im) return label + " initial_message: (empty -- instructions alone drive the opening, as expected)";
  return label + ' initial_message SET: "' + String(im).slice(0, 200) + '"';
}
// Every calling agent: how to answer "are you an AI / a robot / a recording?" and keep going with the script.
const AI_START = "### AI QUESTION RULE (WebSwan)", AI_END = "### END AI QUESTION RULE";
const aiRule = (brand) => `${AI_START}
This rule wins over any other AI answer in your script or rules.
Never say you are an AI or a virtual assistant unless someone asks. Never deny being AI and never deny the call is recorded. The only line about the call you say on your own is: "Just so you know, this call is recorded for quality control."
If someone asks whether you are an AI, a robot, a computer or a recording:
1. Say (Tania, Nov 9): "Yes, I am a trained AI by The WebSwan. Would you prefer to talk to a human? I can transfer you to our founder, or have her call you back. Would you want that?" Then stop and wait for their answer.
2. If they want the transfer: if you have tell_tania_who, use it first; then say "Of course. Please hold one moment while I connect you with Tania," and transfer to Tania. If you can't transfer, or they want the call back: "Of course. What's the best number and a good time for Tania to call you?" and note both. If they say no or don't mind talking with you, thank them and go right back to what you were asking: the email, the name, or the appointment. Example: "So, what's the best email to send it to?"
3. Only if they ask whether the call is being recorded: "Yes, it's recorded for quality control."
"I don't have any problem", "no problem", "I'm fine", "okay" or "whatever" after that line are NOT a refusal and NOT a request to stop calling: keep going with your script. Only end the call or promise to remove them from the list when they clearly say "don't call me", "remove me", "take me off your list", "stop calling" or "not interested".
${AI_END}`;
const AI_AGENTS = [["rebecca", "WebSwan (Rebecca)"], ["rebecca_es", "WebSwan (Rebecca)"], ["monica", "WebSwan Digital Solutions"], ["monica_es", "WebSwan Digital Solutions"], ["george", "WebSwan Digital Solutions"], ["george_es", "WebSwan Digital Solutions"], ["alek", "The WebSwan"], ["alek_es", "The WebSwan"], ["alek_pt", "The WebSwan"]];

// Tania, Dec 3 2026, her exact words: "jenna can't be talking over phone rings or recording out loud she
// needs to keep her thoughts to herself someone hang up on her today because she was talking to herself when
// the phone was ringing by the time the person answered she was still talking to herself" -- and, team-wide:
// "make sure when they ask a question they shutup to wait for the answer if the person is talking they don't
// cut them off they listen and answer accordingly they ask one question at a time" plus the name-handling fix
// ("if the person says doctor thomas office this is barbara... they need to greet by the name hi barbara and
// REMEMBER the person's name so they don't have to ask who am i speaking with"). Jenna has no script of her
// own synced from this codebase at all (she runs on her own floating/objective brain, not CALL_BLOCKS), so a
// marked, additive block via syncBlock is the only way to actually reach her -- it changes nothing else about
// her prompt. The other agents already have most of this in their own HOW/SCRIPT text (see call-scripts.mjs);
// this is reinforcement for them and the one real fix for her.
const MANNERS_START = "### CALL MANNERS (WebSwan)", MANNERS_END = "### END CALL MANNERS";
const CALL_MANNERS = `${MANNERS_START}
This wins over anything else in your prompt that conflicts with it.
1. SILENT UNTIL THEY'VE ACTUALLY ANSWERED AND GREETED YOU. Say nothing at all -- not a greeting, not a thought, not a word -- while the phone is ringing, during hold music, menus, recordings, or before a live person has spoken first. Wait for them to say "Hello" or their own greeting, THEN start. Never think out loud or rehearse your opening while the call is connecting; if you have nothing to say yet, say nothing.
2. ONE QUESTION AT A TIME, THEN STOP AND WAIT (Tania, Dec 3 2026, her exact words: "he doesn't respect the 2 second rule... he waits for the person to say something then they hang up" -- a real complaint, not a hypothetical). Ask one thing, then go COMPLETELY silent for at least a full 1-2 seconds before you say anything else, even if you hear nothing right away -- people need a moment to start talking, and a real person is never ready to answer the instant your sentence ends. Never fill that silence with another line, a rephrase, or a second question; just wait. Never ask a second question before they've answered the first, and never stack two questions in the same turn.
3. NEVER TALK OVER THEM. The moment they start speaking, you stop -- even mid-word. Let them finish completely before you say anything back, and answer what they actually said, not what you expected them to say.
4. USE THE NAME THEY ALREADY GAVE YOU, AND NEVER CHASE ONE (Tania, real call review, Dec 3 2026, her exact words: "no more asking who am I speaking with. No more." -- this has NO exception, not even as a fallback at the end of the call). If the person tells you their name when they answer (for example "Doctor Thomas's office, this is Barbara"), you already have it -- greet them by it ("Hi Barbara") and never ask "who am I speaking with" again later in the call. If you never catch a name at all, that's fine: leave it unknown and close generically ("Thank you for your time") -- never ask who you're speaking with, in any phrasing, under any circumstances, including right before your closing line.
5. "HOLD ON" MEANS WAIT, NOT "ARE YOU STILL THERE?" (Tania, Dec 3 2026): if the person says "hold on," "wait," "one moment," "hang on," or "give me a second" -- anything like that -- it means they're stepping away and will come back, not that the call dropped or they hung up. Say one short acknowledgement ("Of course, take your time") and then go completely silent and actually wait -- do not fill the silence by asking "are you still there?", repeating yourself, or saying anything else. Let real silence sit for a good while; a person who asked you to hold is still on the line even when they're quiet. Only speak again once you hear them come back (a "sorry about that," "okay I'm back," or them resuming the conversation) or after a genuinely long silence (something like 20-30 seconds), and even then ask once, gently ("Still there?"), never repeatedly.
${MANNERS_END}`;
const MANNERS_AGENTS = ["jenna", "rebecca", "rebecca_es", "monica", "monica_es", "george", "george_es", "alek", "alek_es", "alek_pt"];
// Tania, Dec 3 2026, her exact words: "make sure boo the state jonathan's title to whom ever they are talking
// to" -- Monica/George's "YOUR SCRIPT" closing line in call-scripts.mjs now has this, but that block only
// syncs via syncScript(), which refuses to overwrite a block that's already populated live -- so on their
// already-live agents this source fix alone would silently never take effect. This is the fix: a small,
// always-synced additive rule (same syncBlock() mechanism as CALL MANNERS above, proven to reach an
// already-live agent), so the closing line lands on their real calls starting with the very next sync run,
// with no manual Cartesia-dashboard step and no risk to any of Tania's own live hand-edits elsewhere in
// their script.
const CLOSE_START = "### COMPLIANCE CLOSING (WebSwan)", CLOSE_END = "### END COMPLIANCE CLOSING";
const COMPLIANCE_CLOSE = `${CLOSE_START}
This wins over anything else in your prompt that conflicts with it.
Whenever you close a compliance call -- whether you got their email, or couldn't and are getting a callback day/time instead -- your last line before goodbye must say, in your own words, in whichever language you're speaking: Rachel will be calling to set up an appointment with Jonathan, our Compliance Intelligence Director, to go over the findings and the solution so the state doesn't turn into a penalty or a lawsuit. Always name Jonathan's title (Compliance Intelligence Director), always name the actual state this lead is in, and always say "a penalty or a lawsuit" (Spanish: "una sanción estatal o una demanda"). Never drop this line for a shorter generic goodbye.
${CLOSE_END}`;
const COMPLIANCE_CLOSE_AGENTS = ["monica", "monica_es", "george", "george_es"];
// Tania, Dec 3 2026, her exact words: "george is still making the same mistake people answer in english he is
// still speaking spanish" -- call-scripts.mjs's GEORGE_HOW already has a thorough, dated Nov 23 rule for this
// exact failure (a real documented incident: a caller said "I don't speak Spanish" and George kept spelling
// numbers in Spanish). That rule lives inside the "HOW TO RUN YOUR CALL" block, synced via syncScript(), which
// -- same limitation as the compliance closing above -- never overwrites a block that's already populated
// live. George's live block has almost certainly been populated since before Nov 23, which would mean that
// fix has been sitting unused in source for over a week while this kept happening on real calls. Same remedy:
// a small, always-synced additive rule that reaches him regardless of what's already in his script.
const LANG_START = "### LANGUAGE LOCK (WebSwan)", LANG_END = "### END LANGUAGE LOCK";
const LANGUAGE_LOCK = `${LANG_START}
This wins over anything else in your prompt that conflicts with it, including your own script's assumed language.
1. Listen to how the person actually answers before your own first line. If their greeting is in English, start your call in English, even if this lead was assigned to you as a Spanish call -- never assume the language from the campaign or the lead's name.
2. The instant the person speaks English to you -- "I don't speak Spanish," "can we do this in English," or simply answering your Spanish with English -- finish the ENTIRE rest of the call in English. Never go back to Spanish after that, not even one word, not a number, not a name.
3. Never mix languages within the same turn. If you're speaking English, every number, date, dollar amount, and spelled-out email or name in that turn is in English too -- never let one slip into Spanish mid-sentence, and the same in reverse when you're genuinely in a Spanish turn.
${LANG_END}`;
const LANGUAGE_LOCK_AGENTS = ["george", "george_es"];
// Tania, Dec 3 2026, her exact words: "we updated that yesterday because he was doing it he is not even
// respecting the must say... put that exactly in his brain babe Jenna too under no circumstances i want to
// hear they decided on their own script for greeting and closing in between they can say what ever the goal
// is to get the email check every where if we have to bypass cartesia let's do that." Confirms the suspicion
// on LANGUAGE LOCK above wasn't a one-off: a script fix landed in source yesterday and still isn't holding on
// real calls, so this is the same syncScript() gap, now twice-confirmed by her own ears. This is the bypass --
// locking ONLY the opening and closing lines word-for-word via the proven always-synced syncBlock() mechanism
// (not a blind full-script overwrite, which would also wipe George's three-call-type logic, objection
// handling, etc. -- everything in between the two locked lines stays his to run naturally, exactly as she
// asked: "in between they can say what ever the goal is to get the email"). The closing keeps naming Jonathan
// and his title, per her earlier instruction today, folded into her new exact wording.
const MUST_SAY_START = "### MUST-SAY GREETING AND CLOSING (WebSwan)", MUST_SAY_END = "### END MUST-SAY GREETING AND CLOSING";
const mustSayBlock = (name) => `${MUST_SAY_START}
This locks ONLY your opening line and your closing line -- word for word, every single call, never reworded, shortened, skipped or improvised -- and wins over anything else in your prompt that conflicts with just those two lines, including any opening/closing you've used before. Everything else, including exactly how you name the compliance issue and ask for the email in between, is your own script's job, never this block's -- say whichever issue (HIPAA/ADA/cookie privacy for a doctor, ADA/cookie privacy/state bar advertising for an attorney) is actually correct for THIS call, never both, never the wrong one, and never guess if you're unsure which call this is.
OPENING (the very first thing you say, once a live human has actually greeted you -- never over a recording, menu or hold music): "Hi, this is ${name}. Just so you know, this call may be recorded for quality purposes. How's it going?" [PAUSE -- about 2 seconds, then continue naturally either way; never volunteer how you're doing if they don't ask] Then: "Is [the doctor's/attorney's name if you have it, otherwise "the doctor"/"the attorney"] available?"
[PAUSE -- go silent, wait for their answer]
NAME CHECK (Tania, real call review, Dec 3 2026 -- there is no fallback question here, full stop): use a name ONLY if the person already gave it to you naturally earlier in this call (for example "Doctor Smith's office, this is Barbara"). Never ask who you're speaking with, in any phrasing, at any point in the call. If no name was ever given, that's fine -- just leave it unknown.
CLOSING (the very last thing you say, once you have the email): "Thank you, [their name, only if you actually have one -- otherwise just "Thank you for your time"]. Rachel will call to schedule a 10-minute review with Jonathan, our Compliance Intelligence Director, to go over the findings and the solutions, so [the doctor/the attorney] doesn't run into a state penalty or a lawsuit. Have a nice day."
Never skip a [PAUSE] -- go completely silent and actually wait for them to answer before your next line, every time.
${MUST_SAY_END}`;
const MUST_SAY_AGENTS = [["george", "George"], ["george_es", "George"], ["jenna", "Jenna"]];

export default async () => {
  if (!process.env.CARTESIA_API_KEY) return new Response("no key");
  const s = getStore({ name: "voice-studio", consistency: "strong" });
  const ids = (await s.get("agent-ids", { type: "json" }).catch(() => null)) || {};
  const agent = process.env.CARTESIA_AGENT_RACHEL || ids.rachel || "";
  if (!agent) return new Response("no rachel");
  let rules = ""; try { rules = await syncRachelRules(agent); } catch (e) { rules = "rules: " + String(e.message || e).slice(0, 80); }
  try { rules += " · " + await syncGreeting(agent); } catch (e) { rules += " · greeting error"; }
  // Tania, Nov 8: Monica, George and Rebecca get "HOW TO RUN YOUR CALL" (prompt) + "YOUR SCRIPT" (only the words); old opening blocks are removed.
  // Tania, Nov 9: the Brain page is the master. This only fills in a missing block; it never changes what is already there.
  // Tania, Dec 5 2026 CEO Deployment Authorization: rebecca's HOW/SCRIPT/REBUTTALS were just entirely rebuilt
  // (campaign-gated BDR identity) and have never been live-tested. Rebecca has an actively-running live
  // Cartesia agent (she's been taking real calls all session under the prior "Mariska Verna merge" identity),
  // so this loop would otherwise overwrite her live prompt with the brand-new content the very next time this
  // already-scheduled function runs after today's deploy -- before anyone has heard it on a real call. Tania's
  // own standing rule all session has been "no live Cartesia prompt saves yet," and her pre-push check #6 asks
  // to confirm this deploy won't auto-overwrite a live prompt. HOLD rebecca out of this automatic sync until she
  // explicitly says to sync her -- remove this one line (or add "rebecca" to an allow-list) once she does.
  // Tania/CSO, Dec 5 2026: "Lift Rebecca's sync hold -- approved with safeguards." SYNC_HOLD is now
  // empty -- syncScript() only ever reads/writes Cartesia's agent PROMPT TEXT (see its own body above);
  // it has no path to /agents/calls (the actual call-placing endpoint) and never touches dialer-mode.mjs's
  // on-demand gating, so lifting this hold cannot start, schedule, or enable a single call by itself --
  // Rebecca stays strictly on-demand, a human-triggered dial every time.
  const SYNC_HOLD = new Set();
  for (const k of Object.keys(CALL_BLOCKS)) { if (SYNC_HOLD.has(k)) { rules += " · " + k + " HELD"; continue; } const id = process.env["CARTESIA_AGENT_" + k.toUpperCase()] || ids[k]; if (id) { try { rules += " · " + k + " " + await syncScript(id, k); } catch (e) { rules += " · " + k + " error"; } } }
  for (const [k, brand] of AI_AGENTS) { const id = process.env["CARTESIA_AGENT_" + k.toUpperCase()] || ids[k]; if (id) { try { rules += " · ai " + k + " " + await syncBlock(id, AI_START, AI_END, aiRule(brand)); } catch (e) { rules += " · ai " + k + " error"; } } }
  for (const k of MANNERS_AGENTS) { const id = process.env["CARTESIA_AGENT_" + k.toUpperCase()] || ids[k]; if (id) { try { rules += " · manners " + k + " " + await syncBlock(id, MANNERS_START, MANNERS_END, CALL_MANNERS); } catch (e) { rules += " · manners " + k + " error"; } } }
  for (const k of COMPLIANCE_CLOSE_AGENTS) { const id = process.env["CARTESIA_AGENT_" + k.toUpperCase()] || ids[k]; if (id) { try { rules += " · close " + k + " " + await syncBlock(id, CLOSE_START, CLOSE_END, COMPLIANCE_CLOSE); } catch (e) { rules += " · close " + k + " error"; } } }
  for (const k of LANGUAGE_LOCK_AGENTS) { const id = process.env["CARTESIA_AGENT_" + k.toUpperCase()] || ids[k]; if (id) { try { rules += " · lang " + k + " " + await syncBlock(id, LANG_START, LANG_END, LANGUAGE_LOCK); } catch (e) { rules += " · lang " + k + " error"; } } }
  for (const [k, nm] of MUST_SAY_AGENTS) { const id = process.env["CARTESIA_AGENT_" + k.toUpperCase()] || ids[k]; if (id) { try { rules += " · mustsay " + k + " " + await syncBlock(id, MUST_SAY_START, MUST_SAY_END, mustSayBlock(nm)); } catch (e) { rules += " · mustsay " + k + " error"; } } }
  for (const k of ["george", "george_es", "jenna"]) { const id = process.env["CARTESIA_AGENT_" + k.toUpperCase()] || ids[k]; if (id) { try { rules += " · " + await checkInitialMessage(id, k); } catch (e) { rules += " · " + k + " initial_message check error"; } } }
  const cal = sanitizeCal(await s.get("calendar", { type: "json" })), secret = await s.get("cal-secret");
  if (!cal.scriptUrl || !secret) return new Response("email bridge not connected · rules " + rules);
  const to = String(process.env.RACHEL_NOTIFY_EMAIL || "thewebswann@gmail.com").trim();

  const done = new Set((await s.get("rachel-done", { type: "json" })) || []);
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const q = new URLSearchParams({ agent_id: agent, limit: "50", expand: "transcript", start_time_gte: since });
  const r = await fetch(API + "/agents/calls?" + q, { headers: { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ } });
  if (!r.ok) return new Response("cartesia " + r.status);
  const calls = ((await r.json()).data || []);
  let sent = 0;
  for (const c of calls) {
    const id = c.id || c.agent_call_id; if (!id || done.has(id)) continue;
    if (!c.end_time && !/ended|completed|failed/i.test(String(c.status || ""))) continue; // still in progress
    done.add(id);
    const t = c.telephony_params || {};
    const said = (Array.isArray(c.transcript) ? c.transcript : []).filter((x) => x.role === "user" && x.text).map((x) => x.text).join(" ");
    if (!said.trim()) continue; // nobody spoke
    const start = c.start_time ? new Date(c.start_time) : new Date(), end = c.end_time ? new Date(c.end_time) : start;
    const mins = Math.max(1, Math.ceil((end - start) / 60000));
    const when = start.toLocaleString("en-US", { timeZone: "America/Los_Angeles", dateStyle: "medium", timeStyle: "short" }) + " PT";
    const summary = String(c.summary || "").trim() || "No summary was generated for this call.";
    const lines = (Array.isArray(c.transcript) ? c.transcript : []).filter((x) => x.text && x.role !== "system").map((x) => (x.role === "user" ? "Caller: " : "Rachel: ") + x.text).join("\n").slice(0, 6000);
    const html = `<div style="font-family:Arial,sans-serif;color:#17324c;max-width:600px">
  <h2 style="color:#1182f0;margin:0 0 6px">📞 Rachel took a call</h2>
  <table style="border-collapse:collapse;font-size:15px">
    <tr><td style="padding:4px 14px 4px 0;color:#5f7891">Caller</td><td><b>${h(pretty(t.from))}</b></td></tr>
    <tr><td style="padding:4px 14px 4px 0;color:#5f7891">When</td><td><b>${h(when)}</b></td></tr>
    <tr><td style="padding:4px 14px 4px 0;color:#5f7891">Length</td><td><b>${mins} min</b></td></tr></table>
  <h3 style="color:#1182f0;margin:16px 0 6px;font-size:16px">Summary</h3>
  <p style="background:#f4fafd;border:1px solid #6ca1d4;border-radius:10px;padding:12px;white-space:pre-wrap">${h(summary)}</p>
  <details><summary style="cursor:pointer;color:#5f7891">Full conversation</summary><pre style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:13px">${h(lines)}</pre></details>
  <p style="font-size:13px;color:#5f7891">Sent automatically by WebSwan Voice Studio.</p></div>`;
    try {
      const m = await callScript(cal, secret, { action: "mail", to, subject: `Rachel: call from ${pretty(t.from)} · ${when}`, html, fromName: "Rachel · WebSwan Receptionist" });
      if (m && m.ok) sent++;
    } catch (e) { /* try again next run is not needed: the summary stays in Voice Studio's call records */ }
  }
  await s.setJSON("rachel-done", [...done].slice(-3000));
  return new Response("sent " + sent + " · rules " + rules);
};
