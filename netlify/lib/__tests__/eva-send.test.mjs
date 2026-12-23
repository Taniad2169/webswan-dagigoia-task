import test from "node:test";
import assert from "node:assert/strict";
import { runActions, sendAllowed, actionsHelp } from "../agent-actions.mjs";
import { scriptCode } from "../cal.mjs";

const mk = (reply) => { const calls = []; return { calls, scriptCall: async (b) => { calls.push(b); return reply; } }; };

test("sendAllowed: only when Tania's own message says send, and not when she says don't", () => {
  assert.equal(sendAllowed("Eva please send the Bruce draft"), true);
  assert.equal(sendAllowed("send it"), true);
  assert.equal(sendAllowed("save a draft to Bruce"), false);
  assert.equal(sendAllowed(""), false);
  assert.equal(sendAllowed(undefined), false);
  assert.equal(sendAllowed("do not send it yet"), false);
  assert.equal(sendAllowed("don't send anything, just draft it"), false);
});

test("Eva sends one draft by recipient when Tania told her to", async () => {
  const m = mk({ ok: true, to: "bruce@x.com", subject: "Hello" });
  const r = await runActions("eva", "Sending it. ((GMAIL: send | bruce@x.com | Hello))", { scriptCall: m.scriptCall, taniaText: "eva send the draft to bruce" });
  assert.equal(m.calls.length, 1);
  assert.deepEqual(m.calls[0], { action: "send_draft", to: "bruce@x.com", subject: "Hello" });
  assert.match(r.text, /Sent to \*\*bruce@x\.com\*\*/);
});

test("Eva cannot send without Tania's instruction (teammate ASK, schedule, her own idea)", async () => {
  for (const taniaText of [undefined, "", "save a draft for bruce", "please don't send it"]) {
    const m = mk({ ok: true });
    const r = await runActions("eva", "((GMAIL: send | bruce@x.com | Hello))", { scriptCall: m.scriptCall, taniaText });
    assert.equal(m.calls.length, 0, "must not call the script for: " + taniaText);
    assert.match(r.text, /Not sent/);
  }
});

test("only Eva can send, and only one email per message", async () => {
  const m1 = mk({ ok: true });
  const r1 = await runActions("kobe", "((GMAIL: send | bruce@x.com | Hi))", { scriptCall: m1.scriptCall, taniaText: "send it" });
  assert.equal(m1.calls.length, 0); assert.match(r1.text, /Only Eva/);
  const m2 = mk({ ok: true, to: "a@x.com", subject: "S" });
  const r2 = await runActions("eva", "((GMAIL: send | a@x.com | S)) ((GMAIL: send | b@x.com | T))", { scriptCall: m2.scriptCall, taniaText: "send both" });
  assert.equal(m2.calls.length, 1); assert.match(r2.text, /one email per message/);
});

test("a failed send says so plainly and never claims it went out", async () => {
  const m = mk({ error: "no matching draft found" });
  const r = await runActions("eva", "((GMAIL: send | bruce@x.com | Hello))", { scriptCall: m.scriptCall, taniaText: "send it" });
  assert.match(r.text, /NOT sent \(no matching draft found\)/); assert.doesNotMatch(r.text, /📨/);
});

test("a bad target is refused before any call", async () => {
  const m = mk({ ok: true });
  const r = await runActions("eva", "((GMAIL: send | ! | x))", { scriptCall: m.scriptCall, taniaText: "send it" });
  assert.equal(m.calls.length, 0); assert.match(r.text, /Not sent/);
});

test("Eva is told about send; the Gmail script has a guarded send_draft", () => {
  assert.match(actionsHelp("eva"), /GMAIL: send \|/);
  assert.doesNotMatch(actionsHelp("kobe"), /GMAIL: send/);
  const code = scriptCode("secret");
  assert.ok(code.includes("send_draft") && code.includes("hit.length !== 1") && code.includes(".send()"));
});

test("Eva knows she can make PDFs (the marker format) and is told never to say she can't", () => {
  const h = actionsHelp("eva");
  assert.ok(h.includes("===WEBSWAN REPORT===") && h.includes("===END REPORT==="));
  assert.match(h, /never say you cannot make a PDF/);
  assert.match(h, /color WebSwan logo and Tania's round photo/);
  assert.match(h, /EVERY PDF you make, of any kind/);
  assert.ok(h.includes("FACTS:") && h.includes("SCORE:") && h.includes("Should fix"));
  assert.doesNotMatch(actionsHelp("kobe"), /WEBSWAN REPORT/);
});

// Tania, Dec 23 2026: read the email in chat, say "send it", Eva sends exactly that text.
const seq = (replies) => { const calls = []; let i = 0; return { calls, scriptCall: async (b) => { calls.push(b); return replies[i++]; } }; };

test("sendnew saves the approved text as a draft, then sends that exact draft", async () => {
  const m = seq([{ ok: true, draftId: "r123abc456" }, { ok: true, to: "bruce@x.com", subject: "Hello" }]);
  const r = await runActions("eva", "On it. ((GMAIL: sendnew | bruce@x.com | Hello | Hi Bruce,\n\nThanks for your time.))", { scriptCall: m.scriptCall, taniaText: "ok send it" });
  assert.equal(m.calls.length, 2);
  assert.equal(m.calls[0].action, "draft");
  assert.equal(m.calls[0].text, "Hi Bruce,\n\nThanks for your time.");
  assert.deepEqual(m.calls[1], { action: "send_draft", draftId: "r123abc456", to: "bruce@x.com" });
  assert.match(r.text, /Sent to \*\*bruce@x\.com\*\*/);
});

test("sendnew does nothing unless Tania's own message says send", async () => {
  for (const taniaText of [undefined, "", "write an email to bruce", "ok looks good", "don't send it yet"]) {
    const m = seq([{ ok: true, draftId: "x" }]);
    const r = await runActions("eva", "((GMAIL: sendnew | bruce@x.com | Hello | Hi Bruce))", { scriptCall: m.scriptCall, taniaText });
    assert.equal(m.calls.length, 0, "must not touch Gmail for: " + taniaText);
    assert.match(r.text, /Not sent/);
  }
});

test("sendnew: one per message, only Eva, never cold senders, valid address and no markup", async () => {
  const m = seq([{ ok: true, draftId: "d1" }, { ok: true, to: "a@x.com", subject: "S" }, { ok: true, draftId: "d2" }]);
  await runActions("eva", "((GMAIL: sendnew | a@x.com | S | one)) ((GMAIL: sendnew | b@x.com | T | two))", { scriptCall: m.scriptCall, taniaText: "send both" });
  assert.equal(m.calls.length, 2, "second email in the same message must not be touched");
  const k = seq([{ ok: true, draftId: "d" }]);
  await runActions("kobe", "((GMAIL: sendnew | a@x.com | S | hi))", { scriptCall: k.scriptCall, taniaText: "send it" });
  assert.equal(k.calls.length, 0);
  const c = seq([{ ok: true, draftId: "d" }]);
  const rc = await runActions("eva", "((GMAIL: sendnew | a@x.com | S | hi))", { scriptCall: c.scriptCall, taniaText: "send it", from: "campaign" });
  assert.equal(c.calls.length, 0); assert.match(rc.text, /cold emails/i);
  const bad = seq([{ ok: true, draftId: "d" }]);
  await runActions("eva", "((GMAIL: sendnew | not-an-email | S | hi))", { scriptCall: bad.scriptCall, taniaText: "send it" });
  assert.equal(bad.calls.length, 0);
});

test("sendnew: if Gmail cannot save the draft or send it, nothing is reported as sent", async () => {
  const a = seq([{ error: "boom" }]);
  const ra = await runActions("eva", "((GMAIL: sendnew | a@x.com | S | hi))", { scriptCall: a.scriptCall, taniaText: "send it" });
  assert.equal(a.calls.length, 1); assert.match(ra.text, /NOT sent/); assert.doesNotMatch(ra.text, /📨 Sent/);
  const b = seq([{ ok: true, draftId: "d9" }, { error: "no matching draft found" }]);
  const rb = await runActions("eva", "((GMAIL: sendnew | a@x.com | S | hi))", { scriptCall: b.scriptCall, taniaText: "send it" });
  assert.match(rb.text, /NOT sent/); assert.match(rb.text, /Drafts/);
});

test("Eva is told the read-it-first flow for sendnew", () => {
  const t = actionsHelp("eva");
  assert.ok(t.includes("sendnew") && /Shall I send it/.test(t) && /Tatiana or Dispatch never use sendnew/.test(t));
});
