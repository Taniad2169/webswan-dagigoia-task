// Dec 12 2026, two things Tania asked for in one breath:
//   "make sure that Rachel knows if someone make small talk with her she follows if they ask her for recipe she
//    knows she gives be human respond to people and go back to business"
//   "mariska also if she receives anything from the team to notify me as well boo"
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import { PERMANENT_CHAR_HARD_CAP } from "../prompt-safeguards.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { liveBlocksFor } from "../../functions/rachel-after-call.mjs";

const wp = (() => { try { return fs.readFileSync(new URL("../../../../daily-task/index.html", import.meta.url), "utf8"); } catch (e) { return null; } })();
const skipWp = wp ? false : "WorkPilot not checked out beside this repo";

// ---------------------------------------------------------------------------------- Rachel, on the phone
const rachel = CALL_BLOCKS.rachel.join("\n\n");

test("Rachel follows small talk, answers an off-topic question, and brings it back herself", () => {
  assert.match(rachel, /SMALL TALK AND OFF-TOPIC QUESTIONS/, "the section must exist in her live blocks");
  assert.match(rachel, /recipe/i, "a recipe is the example Tania gave; it must be in there by name");
  assert.match(rachel, /follow it, never shut it down/i, "she follows small talk instead of closing it down");
  assert.match(rachel, /React to what they actually said, not with a script line/i, "and reacts, rather than reciting");
  assert.match(rachel, /answer warmly and for real/i, "an off-topic question gets a real answer");
  assert.match(rachel, /"I can't help with that" is the wrong answer, and so is calling it off-topic/,
    "both deflections must be named as wrong, or she will keep using them");
  assert.match(rachel, /Then YOU bring it back, no apology/, "she returns to business herself, without apologising");
});

test("being human did not loosen Rachel's guardrails", () => {
  // The small-talk section defers to GUARDRAILS rather than restating it (her prompt is 486 chars from the
  // Cartesia cap, so a second copy is not affordable) -- so check GUARDRAILS itself still carries the limits.
  assert.match(rachel, /GUARDRAILS still hold/, "the section must point back at her guardrails");
  assert.match(rachel, /never give formal legal advice or claim to be an attorney/i, "still no legal advice");
  assert.match(rachel, /Never invent a price, a client count, a statistic or a finding/,
    "she still may not invent a price or a finding");
  assert.match(rachel, /Never collect patient health records or confidential legal case facts/,
    "nothing about a specific patient or legal matter, however friendly the call");
  assert.match(rachel, /INBOUND ONLY/, "she is still inbound-only -- she must never start calling leads");
  assert.match(rachel, /"Thank you for calling The WebSwan, this is Rachel Bennett\. This call is being recorded\. How may I assist you\?"/,
    "her word-for-word greeting must be untouched");
  assert.match(rachel, /NEVER transfer or connect them live/, "the do-not-transfer-to-Tania rule survives");
});

test("Rachel's prompt still fits her budget, measured the way it actually ships", () => {
  // Measure what really goes live, as practice-sim.test.mjs and acceptance-dec7.test.mjs do: the blocks are only
  // part of it. withPhoneRules() prepends her inbound rules and the RACHEL_RULES sync block is added on top, and
  // it is THAT total that has to fit. Measuring CALL_BLOCKS.rachel alone reads as comfortable (~25k) while the
  // real prompt sits near 29k -- which is exactly the mistake that pushed her over the cap while this was written.
  const real = withPhoneRules(CALL_BLOCKS.rachel.join("\n\n"), "rachel").length + liveBlocksFor("rachel").join("\n\n").length;
  assert.ok(real < PERMANENT_CHAR_HARD_CAP,
    "over " + PERMANENT_CHAR_HARD_CAP + " and her sync is REFUSED -- she silently keeps her old prompt. Now " + real);
  // The repo's own budget is 29,000 (acceptance-dec7), deliberately 1,000 under Cartesia's cap. She has ~200 chars
  // spare. If this fails, TRIM her prompt -- never raise the number: Cartesia's limit does not move, and a refused
  // sync is silent, so she would just keep answering calls with an older prompt.
  assert.ok(real < 29000, "over her 29,000 budget -- trim before adding. Now " + real);
});

// ---------------------------------------------------------------------------------- Mariska, in WorkPilot
// Message shapes copied from the real senders, not invented.
const fromTeam = [
  { from: "rebecca", msg: { id: "m1", role: "user", kind: "handoff", from: "rebecca", text: "Rebecca booked someone" } },
  { from: "jonathan", msg: { id: "m2", role: "user", kind: "handoff", from: "jonathan", text: "Jonathan cleared his queue" } },
  { from: "rachel", msg: { id: "m3", role: "user", kind: "handoff", from: "rachel", text: "Rachel finished her calls" } },
  { from: "eva", msg: { id: "m4", role: "user", kind: "handoff", from: "eva", text: "Eva pushed the drafts" } },
  { from: "sebastien", msg: { id: "m5", role: "user", kind: "handoff", from: "sebastien", text: "Sebastien profiled the prospects" } },
  { from: "dispatch", msg: { id: "m6", role: "user", kind: "handoff", from: "dispatch", text: "Aleksander task report" } },
  { from: "voice-sync", msg: { id: "m7", role: "user", kind: "handoff", from: "voice-sync", text: "Rachel's prompt sync was REFUSED" } },
  { from: "voice", msg: { id: "m8", role: "user", kind: "handoff", from: "voice", text: "Live call booked" } },
  { from: "a scheduled job", msg: { id: "m9", role: "agent", kind: "reminder", text: "Hot leads" } },
  { from: "a handoff job", msg: { id: "m10", role: "agent", kind: "success", text: "All 4 deliverables in" } }
];
const herOwn = { id: "t1", role: "user", text: "mariska what do i have today" }; // no `from` -- this is how team.mjs stores hers

function runMariska({ messages, seenId = "" }) {
  const src = wp.match(/async function mariskaCheckNew\(\) \{[\s\S]*?\n            \}\n/)[0];
  const dot = { style: { display: "none" } };
  const window = { wpActive: () => true, wpGmail: { idToken: async () => "tok" } };
  const document = { getElementById: (id) => (id === "mariskaOverlay" ? null : id === "mariskaDot" ? dot : null) };
  const fetch = async (url, o) => {
    assert.deepEqual(JSON.parse(o.body), { action: "history", agent: "mariska" });
    return { ok: true, json: async () => ({ messages, seenId }) };
  };
  const fn = new Function("window", "document", "fetch", src + "\nreturn mariskaCheckNew;")(window, document, fetch);
  return fn().then(() => dot.style.display);
}

test("anything from the team lights Mariska's dot", { skip: skipWp }, async () => {
  for (const { from, msg } of fromTeam) {
    assert.equal(await runMariska({ messages: [msg] }), "block", "a message from " + from + " must light her dot");
  }
});

test("a team note whose `from` came back empty still lights it (kind is the backstop)", { skip: skipWp }, async () => {
  // team-schedule.mjs sends `from: n.from`; if that stored note ever lacks a sender the message would otherwise
  // be indistinguishable from one of Tania's own. Every team note carries a kind, so that is the fallback.
  assert.equal(await runMariska({ messages: [{ id: "e1", role: "user", kind: "handoff", from: "", text: "timed note" }] }),
    "block", "an empty `from` must not make a team note invisible again");
  assert.equal(await runMariska({ messages: [{ id: "e2", role: "user", kind: "handoff", text: "timed note" }] }),
    "block", "nor a missing `from`");
});

test("Tania's own messages to Mariska never light Mariska's own dot", { skip: skipWp }, async () => {
  assert.equal(await runMariska({ messages: [herOwn] }), "none", "her own typed message is not a notification");
  assert.equal(await runMariska({ messages: [herOwn, { ...herOwn, id: "t2" }] }), "none", "nor several of them");
});

test("Mariska's dot still goes out once she has read it", { skip: skipWp }, async () => {
  const m = fromTeam[0].msg;
  assert.equal(await runMariska({ messages: [m], seenId: "m1" }), "none", "already seen -> no dot");
  // A team message she has NOT seen, with her own reply typed after it, still counts: her reply is filtered out.
  assert.equal(await runMariska({ messages: [m, herOwn] }), "block", "her own reply does not hide an unread team message");
});

// The structural guard: every place in the codebase that notifies Mariska must send a shape her dot can see.
// If someone adds a notification with role:'user' and no `from`, this fails here instead of going silent for weeks.
test("every sender into Mariska's chat uses a shape her dot can actually see", () => {
  const roots = ["netlify/lib", "netlify/functions"];
  const base = new URL("../../../", import.meta.url).pathname;
  const files = [];
  for (const r of roots) {
    const dir = path.join(base, r);
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith(".mjs")) files.push(path.join(dir, f));
    }
  }
  let checked = 0;
  const bad = [];
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    // Each addMessages("mariska", [{ ... }]) call: grab the first object literal.
    for (const m of src.matchAll(/addMessages\(\s*"mariska"\s*,\s*\[\s*\{([\s\S]{0,400}?)\}/g)) {
      const obj = m[1];
      checked++;
      const roleUser = /role:\s*"user"/.test(obj);
      // `from` may be a variable, not a literal: team-schedule.mjs passes `from: n.from` and team.mjs
      // `from: agent`. Both are fine -- accept any value, not only a quoted string.
      const hasFrom = /\bfrom:\s*[^,}\s]/.test(obj);
      const hasKind = /\bkind:\s*[^,}\s]/.test(obj);
      if (roleUser && !hasFrom && !hasKind) bad.push(path.basename(f) + ": role:'user' with neither `from` nor `kind` -- her dot will not see this");
    }
  }
  assert.ok(checked >= 8, "expected to find Mariska's senders; found " + checked);
  assert.deepEqual(bad, [], "these notifications would be invisible on her button:\n" + bad.join("\n"));
});
