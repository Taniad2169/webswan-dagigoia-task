import test from "node:test";
import assert from "node:assert/strict";
import { leadIdCandidates, stripWpPrefix, resolveCallTarget, realLeadFields, mergeCallComment, twoSidedTranscript, testKind, isEmailOutcome, lavenderDecision, mergeLog, callIsFinished, LAVENDER_AUTOMATION_ENABLED } from "../wp-sync-helpers.mjs";

const doc = (fields) => ({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])) });

test("leadIdCandidates: wp- prefix stripped first, raw second, numeric / callback ids never looked up", () => {
  assert.deepEqual(leadIdCandidates("wp-AbC123xyz"), ["AbC123xyz", "wp-AbC123xyz"]);
  assert.deepEqual(leadIdCandidates("wp-ai-p3157350131"), ["ai-p3157350131", "wp-ai-p3157350131"]);
  assert.deepEqual(leadIdCandidates("wp-wp-acme-dental"), ["wp-acme-dental", "wp-wp-acme-dental", "acme-dental"]);
  assert.deepEqual(leadIdCandidates("wp-12"), [], "a hand-typed WorkPilot lead (numeric id) is not a Firestore doc");
  assert.deepEqual(leadIdCandidates("cb_ab12cd34ef"), [], "a callback-calendar id is never a lead");
  assert.deepEqual(leadIdCandidates(""), []);
  assert.deepEqual(leadIdCandidates("../other/doc"), [], "no path tricks");
  assert.equal(stripWpPrefix("wp-xyz"), "xyz");
});

test("resolveCallTarget: metadata id that exists wins; no ai-p row is chosen", async () => {
  const seen = [];
  const fetchLead = async (id) => { seen.push(id); return id === "LeadDoc1" ? doc({ name: "Dr. Real" }) : null; };
  const r = await resolveCallTarget({ metadataLeadId: "wp-LeadDoc1", phone: "(315) 735-0131", callId: "c1", fetchLead });
  assert.equal(r.docId, "LeadDoc1");
  assert.equal(r.kind, "lead");
  assert.equal(r.fromMetadata, true);
  assert.deepEqual(seen, ["LeadDoc1"]);
});

test("resolveCallTarget: an existing ai-* row resolved from metadata is kind ai-row", async () => {
  const r = await resolveCallTarget({ metadataLeadId: "wp-ai-p3157350131", phone: "3157350131", callId: "c1", fetchLead: async (id) => (id === "ai-p3157350131" ? doc({ comment: "x" }) : null) });
  assert.equal(r.kind, "ai-row"); assert.equal(r.docId, "ai-p3157350131"); assert.equal(r.fromMetadata, true);
});

test("resolveCallTarget: falls back to ai-p<phone> when the id is missing, a cb_ id, numeric, or the doc does not exist", async () => {
  for (const md of ["", undefined, "cb_1234abcd", "wp-77", "wp-NoSuchDoc"]) {
    const r = await resolveCallTarget({ metadataLeadId: md, phone: "+1 (315) 735-0131", callId: "c9", fetchLead: async () => null });
    assert.equal(r.docId, "ai-p3157350131", String(md));
    assert.equal(r.kind, "phone-row"); assert.equal(r.fromMetadata, false);
  }
  const noPhone = await resolveCallTarget({ metadataLeadId: "", phone: "", callId: "c/9 x", fetchLead: async () => null });
  assert.equal(noPhone.docId, "ai-c9x");
});

test("resolveCallTarget: a real lookup failure throws (call is retried, never mis-filed on the phone row)", async () => {
  await assert.rejects(resolveCallTarget({ metadataLeadId: "wp-Abc", phone: "3157350131", callId: "c", fetchLead: async () => { throw new Error("WorkPilot lookup 503"); } }), /503/);
});

test("realLeadFields: only comment, lastCall* and an email the lead did not have", () => {
  const f = realLeadFields({ comment: "C", outcome: "Email captured", whenIso: "2026-12-07T14:10:00Z", agent: "Jenna", callId: "abc", email: "a@b.com", existing: doc({ name: "Dr. Real", email: "" }) });
  assert.deepEqual(Object.keys(f).sort(), ["comment", "email", "lastCallAgent", "lastCallAt", "lastCallId", "lastCallOutcome"]);
  for (const forbidden of ["name", "companyName", "industry", "notes", "category", "status", "timestamp", "decisionMakerName"]) assert.ok(!(forbidden in f), forbidden);
  const g = realLeadFields({ comment: "C", outcome: "Talked", whenIso: "t", agent: "Jenna", callId: "abc", email: "new@x.com", existing: doc({ email: "keep@me.com" }) });
  assert.ok(!("email" in g), "an existing email is never overwritten");
});

test("mergeCallComment: prepends on top of the old comment, dedupes by Call ID, caps length", () => {
  assert.deepEqual(mergeCallComment("NEW Call ID c2", "OLD Call ID c1", "c2").comment.startsWith("NEW Call ID c2"), true);
  assert.ok(mergeCallComment("NEW Call ID c2", "OLD Call ID c1", "c2").comment.includes("OLD Call ID c1"));
  assert.deepEqual(mergeCallComment("NEW Call ID c1", "OLD Call ID c1", "c1"), { skip: true });
  assert.equal(mergeCallComment("N", "", "c1").comment, "N");
  assert.equal(mergeCallComment("x".repeat(4000), "old", "c1").comment.length, 3000);
});

test("twoSidedTranscript: Agent:/They: prefixes, capped at 2500", () => {
  const t = twoSidedTranscript([{ role: "agent", text: "Hi, this is Jenna." }, { role: "user", text: "Hello" }, { role: "user", text: "" }, { role: "assistant", content: "ok" }]);
  assert.equal(t, "Agent: Hi, this is Jenna.\nThey: Hello\nAgent: ok");
  assert.equal(twoSidedTranscript(Array.from({ length: 400 }, () => ({ role: "user", text: "blah blah blah" }))).length, 2500);
  assert.equal(twoSidedTranscript(null), "");
});

test("testKind: Tania's phones are tagged, inbound from the forwarded business line is tagged, real numbers are not", () => {
  assert.equal(testKind({ inbound: false, other: "(415) 618-9200" }), "test-call");
  assert.equal(testKind({ inbound: false, other: "+15166100203" }), "test-call");
  assert.equal(testKind({ inbound: true, other: "+14158770687" }), "forwarded-business-line");
  assert.equal(testKind({ inbound: false, other: "+13157350131" }), "");
  assert.equal(testKind({ inbound: true, other: "" }), "");
});

test("isEmailOutcome: email outcomes and the Rachel combos, nothing else", () => {
  for (const o of ["Email captured", "Email captured (interested)", "Transferred to Rachel · Email captured", "Got Rachel's number · Email captured"]) assert.equal(isEmailOutcome(o), true, o);
  for (const o of ["Talked", "Voicemail", "Interested", "Appointment booked", "Transferred to Rachel", ""]) assert.equal(isEmailOutcome(o), false, o);
});

test("lavenderDecision: queues only for an email outcome on a call that resolved to an existing lead", () => {
  const base = { enabled: true, outcome: "Email captured", resolvedKind: "lead", fromMetadata: true, email: "familydental27@yahoo.com", isTest: false, existing: doc({ name: "x" }) };
  assert.equal(LAVENDER_AUTOMATION_ENABLED, false, "email capture is dark green automatically; lavender is Tania's button only");
  assert.equal(lavenderDecision({ ...base, enabled: undefined }).queue, false, "default is off");
  assert.equal(lavenderDecision(base).queue, true);
  assert.equal(lavenderDecision({ ...base, resolvedKind: "ai-row" }).queue, true);
  assert.equal(lavenderDecision({ ...base, enabled: false }).queue, false, "one-line off switch");
  assert.equal(lavenderDecision({ ...base, outcome: "Talked" }).queue, false);
  assert.equal(lavenderDecision({ ...base, resolvedKind: "phone-row", fromMetadata: false }).queue, false, "autodial leads Tania did not push are not auto-lavendered");
  assert.equal(lavenderDecision({ ...base, isTest: true }).queue, false);
  assert.equal(lavenderDecision({ ...base, email: "not-an-email" }).queue, false);
  assert.equal(lavenderDecision({ ...base, existing: doc({ lavenderQueuedAt: "2026-12-07T00:00:00Z" }) }).queue, false, "idempotent: never fires twice for the same lead");
});

test("mergeLog: dedupes by id+reason and keeps only the newest entries", () => {
  const prev = [{ id: "a", reason: "r1" }, { id: "b", reason: "r2" }];
  const m = mergeLog(prev, [{ id: "a", reason: "r1" }, { id: "c", reason: "r3" }], 3);
  assert.deepEqual(m.map((x) => x.id), ["a", "b", "c"]);
  assert.deepEqual(mergeLog(m, [{ id: "d", reason: "r" }], 3).map((x) => x.id), ["b", "c", "d"]);
  assert.deepEqual(mergeLog(undefined, undefined), []);
});

test("callIsFinished: ended statuses, end_time, or older than 30 minutes", () => {
  const now = Date.parse("2026-12-07T15:00:00Z");
  assert.equal(callIsFinished({ end_time: "x" }, now), true);
  assert.equal(callIsFinished({ status: "completed" }, now), true);
  assert.equal(callIsFinished({ status: "no_answer" }, now), true);
  assert.equal(callIsFinished({ status: "in_progress", start_time: "2026-12-07T14:55:00Z" }, now), false);
  assert.equal(callIsFinished({ status: "in_progress", start_time: "2026-12-07T14:10:00Z" }, now), true);
  assert.equal(callIsFinished({ status: "queued" }, now), false);
});
