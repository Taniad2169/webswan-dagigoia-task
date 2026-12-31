// Tatiana's 3-email sequence: parsing, reply sorting, and the daily runner with fake Gmail/CRM/stores (no network, no clock).
import test from "node:test";
import assert from "node:assert/strict";
import { parseSequence, addSequence, classifyReply, strongestReply, runColdSequences, isBlocked } from "../cold-sequence.mjs";
import { parseActions, MAX_SEQ } from "../tatiana-assistant-core.mjs";
import { dueJobs, JOBS } from "../team-jobs.mjs";

const T = (d) => new Date("2026-12-31T15:00:00Z").getTime() + d * 864e5;
const good = "pat@acme.com | Quick follow-up on your page | Hi Pat, I looked again at your contact page and the phone number is still not tap to call, which costs you calls from phones. Happy to show you the one-line fix. | Last note from me | Hi Pat, closing the loop. If a quick fix to your contact page is useful, reply and I will send it over.";
const mem = (init) => { let v = init; return { get: async () => v, set: async (x) => { v = x; }, peek: () => v }; };
function setup({ sentDaysAgo = 4, emails = [], state = "waiting", extra = {} } = {}) {
  const now = new Date(T(0));
  const p = parseSequence(good); assert.ok(p.ok, p.why);
  const seqMap = addSequence({}, p.entry, [], { name: "Pat", company: "Acme" }, now).map;
  Object.assign(seqMap["pat@acme.com"], { state }, extra);
  const crm = mem([{ id: "r1", to: "pat@acme.com", subject: "Hello", by: "campaign", status: "sent", sentAt: new Date(T(-sentDaysAgo)).toISOString() }]);
  const seqStore = mem(seqMap), blockStore = mem([]), told = [], calls = [];
  const scriptCall = async (b) => { calls.push(b); if (b.action === "inbox") return { ok: true, emails }; if (b.action === "draft") return { ok: true, draftId: "d1" }; return { ok: true, emails: [] }; };
  return { now, crm, seqStore, blockStore, told, calls, run: (o = {}) => runColdSequences({ crmStore: crm, seqStore, blockStore, scriptCall, tellMariska: async (t) => { told.push(t); }, now, ...o }) };
}

test("parseSequence accepts exactly five parts and refuses bad ones", () => {
  assert.ok(parseSequence(good).ok);
  assert.equal(parseSequence("a@b.com | s | b").ok, false);
  assert.equal(parseSequence(good.replace("pat@acme.com", "not-an-email")).ok, false);
  assert.equal(parseSequence(good.replace(/Hi Pat, closing the loop[^|]*$/, "short")).ok, false);
  assert.equal(parseSequence(good.replace("Last note from me", "<function_calls>x")).ok, false);
});
test("addSequence: blocked address refused, started sequence is not overwritten, waiting one is replaced", () => {
  const e = parseSequence(good).entry, now = new Date(T(0));
  assert.equal(addSequence({}, e, ["pat@acme.com"], {}, now).ok, false);
  const m = addSequence({}, e, [], {}, now).map;
  assert.equal(addSequence(m, e, [], {}, now).ok, true);
  m["pat@acme.com"].state = "f1";
  assert.equal(addSequence(m, e, [], {}, now).ok, false);
});
test("classifyReply sorts the reply kinds", () => {
  assert.equal(classifyReply({ from: "MAILER-DAEMON@x", subject: "Delivery Status Notification (Failure)" }), "bounce");
  assert.equal(classifyReply({ subject: "Automatic reply: out of office", snippet: "I am away" }), "ooo");
  assert.equal(classifyReply({ subject: "Re: hi", snippet: "Please unsubscribe me" }), "unsubscribe");
  assert.equal(classifyReply({ subject: "Re: hi", snippet: "No thanks, not interested" }), "not_interested");
  assert.equal(classifyReply({ subject: "Re: hi", snippet: "Sounds good, how much is it?" }), "positive");
  assert.equal(classifyReply({ subject: "Re: hi", snippet: "Who is this?" }), "neutral");
  assert.equal(strongestReply(["ooo", "positive", "unsubscribe"]), "unsubscribe");
});
test("a lead whose email 1 is not sent yet is left waiting, nothing drafted", async () => {
  const s = setup(); s.crm.set([{ id: "r1", to: "pat@acme.com", status: "draft" }]);
  const r = await s.run(); assert.equal(r.drafted, 0); assert.equal(s.calls.filter((c) => c.action === "draft").length, 0);
});
test("day 2 after the send: nothing yet", async () => {
  const s = setup({ sentDaysAgo: 2 }); const r = await s.run(); assert.equal(r.drafted, 0);
});
test("day 3: follow-up 1 is saved as a draft (never sent) and Mariska is told", async () => {
  const s = setup({ sentDaysAgo: 3.2 }); const r = await s.run();
  assert.equal(r.drafted, 1);
  const d = s.calls.filter((c) => c.action === "draft"); assert.equal(d.length, 1); assert.equal(d[0].to, "pat@acme.com"); assert.equal(d[0].subject, "Quick follow-up on your page");
  assert.ok(!s.calls.some((c) => /send/i.test(c.action) && c.action !== "inbox"));
  assert.equal(s.seqStore.peek()["pat@acme.com"].state, "f1");
  assert.match(s.told.join("\n"), /follow-up 1/);
});
test("running again the same day does not draft twice", async () => {
  const s = setup({ sentDaysAgo: 3.2 }); await s.run(); const r2 = await s.run(); assert.equal(r2.drafted, 0);
  assert.equal(s.calls.filter((c) => c.action === "draft").length, 1);
});
test("day 8 and 5 days after follow-up 1: follow-up 2 is drafted, then Mariska hears all 3 are done", async () => {
  const s = setup({ sentDaysAgo: 8.2, state: "f1", extra: { f1At: new Date(T(-5.1)).toISOString() } });
  const r = await s.run(); assert.equal(r.drafted, 1); assert.equal(r.completed, 1);
  assert.equal(s.seqStore.peek()["pat@acme.com"].state, "done");
  assert.match(s.told.join("\n"), /all 3 emails are done/);
});
test("follow-up 2 waits when follow-up 1 was drafted less than 5 days ago", async () => {
  const s = setup({ sentDaysAgo: 8.2, state: "f1", extra: { f1At: new Date(T(-2)).toISOString() } });
  const r = await s.run(); assert.equal(r.drafted, 0);
});
test("a positive reply stops the follow-ups and tells Mariska it is Tania's turn", async () => {
  const s = setup({ sentDaysAgo: 4, emails: [{ from: "pat@acme.com", subject: "Re: hello", snippet: "Yes, interested, call me" }] });
  const r = await s.run(); assert.equal(r.replied, 1); assert.equal(r.drafted, 0);
  assert.equal(s.seqStore.peek()["pat@acme.com"].state, "replied"); assert.match(s.told.join("\n"), /replied/);
});
test("an unsubscribe stops the sequence and blocks the address for good", async () => {
  const s = setup({ sentDaysAgo: 4, emails: [{ from: "pat@acme.com", subject: "Re: hello", snippet: "unsubscribe me please" }] });
  const r = await s.run(); assert.equal(r.stopped, 1); assert.equal(r.drafted, 0);
  assert.ok(await isBlocked("PAT@acme.com", s.blockStore));
});
test("out of office pauses instead of drafting", async () => {
  const s = setup({ sentDaysAgo: 4, emails: [{ from: "pat@acme.com", subject: "Out of office", snippet: "away until Monday" }] });
  const r = await s.run(); assert.equal(r.drafted, 0); assert.ok(s.seqStore.peek()["pat@acme.com"].pausedUntil);
});
test("if the reply check fails nothing is drafted (never guess)", async () => {
  const s = setup({ sentDaysAgo: 4 }); const bad = async (b) => { if (b.action === "inbox") throw new Error("boom"); return { ok: true }; };
  const r = await runColdSequences({ crmStore: s.crm, seqStore: s.seqStore, blockStore: s.blockStore, scriptCall: bad, tellMariska: async () => {}, now: s.now });
  assert.equal(r.failed, 1); assert.equal(r.drafted, 0);
});
test("the daily cap on follow-up drafts is respected", async () => {
  const s = setup({ sentDaysAgo: 4 }); const r = await s.run({ maxDrafts: 0 }); assert.equal(r.drafted, 0);
});
test("parseActions pulls SEQUENCE out of the answer and the job rides the existing morning run", () => {
  const a = parseActions("Done. ((SEQUENCE: " + good.slice(0, 40) + "...)) Bye"); assert.equal(a.seq.length, 1); assert.ok(!/SEQUENCE/.test(a.text)); assert.ok(MAX_SEQ >= 1);
  assert.ok(dueJobs(new Date("2026-12-31T15:00:00Z")).includes("coldseq_daily")); assert.equal(typeof JOBS.coldseq_daily, "function");
});
