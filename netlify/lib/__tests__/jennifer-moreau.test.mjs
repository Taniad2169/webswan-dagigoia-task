// Tania, Dec 27 2026, her exact workflow: a prospect says yes to being contacted by the doctor/lawyer -> Jennifer
// Moreau sends ONE email to the practice's own office, subject exactly "WSMN client/patient requesting to be
// contacted or need appointment", body has practice, doctor/attorney, contact info and state -- never a phone
// call -- and a notification goes from her profile to Sentinel with practice, doctor/attorney and state, so
// Tania can verify a lead was really sent if a practice ever claims otherwise. Replaces the old call-vs-email
// tiering (the retired "Jennifer Reid" Mode 1 booking call).
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const mem = new Map();
const mkStore = () => ({
  async get(k, o) { if (!mem.has(k)) return null; const v = mem.get(k); return o && o.type === "json" ? JSON.parse(v) : v; },
  async set(k, v) { mem.set(k, String(v)); },
  async setJSON(k, v) { mem.set(k, JSON.stringify(v)); },
  async delete(k) { mem.delete(k); },
  async list({ prefix = "" } = {}) { return { blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
});
mock.module("@netlify/blobs", { namedExports: { getStore: () => mkStore() } });

const { store, emailPractice, notifySentinelOfLead } = await import("../central.mjs");

const s = store();
const mailCalls = [];
const realFetch = globalThis.fetch;

test.beforeEach(async () => {
  mem.clear();
  mailCalls.length = 0;
  await s.setJSON("calendar", { scriptUrl: "https://script.google.com/macros/s/abc123/exec" });
  await s.set("cal-secret", "shh");
  globalThis.fetch = async (url, init) => {
    mailCalls.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
});
test.after(() => { globalThis.fetch = realFetch; });

const rec = () => ({
  id: "cr_test1", at: Date.parse("2026-12-27T18:00:00Z"), kind: "lead", providerCode: "FL-1234AB",
  providerName: "Dr. Darsine", providerPractice: "RW Family Practice", name: "Jane Caller", phone: "+14155550123",
  email: "jane@example.com", bestTime: "Mornings", city: "Miami", state: "FL"
});

test("emailPractice: exactly one email, exact subject, body has practice, doctor/attorney, contact and state", async () => {
  const r = await emailPractice(s, rec(), "office@rwfamilypractice.com");
  assert.equal(r.ok, true);
  assert.equal(mailCalls.length, 1, "exactly one email is sent, never a call");
  const m = mailCalls[0];
  assert.equal(m.action, "mail");
  assert.equal(m.to, "office@rwfamilypractice.com");
  assert.equal(m.subject, "WSMN client/patient requesting to be contacted or need appointment");
  assert.match(m.fromName, /Jennifer Moreau/);
  assert.match(m.html, /RW Family Practice/, "practice name in body");
  assert.match(m.html, /Dr\. Darsine/, "doctor/attorney name in body");
  assert.match(m.html, /Jane Caller/, "prospect's name in body");
  assert.match(m.html, /\+14155550123/, "prospect's phone in body");
  assert.match(m.html, /jane@example\.com/, "prospect's email in body");
  assert.match(m.html, /Miami, FL/, "state/location in body");
  assert.ok(!/Jennifer (Moreau )?is calling|will call you|phone you/i.test(m.html), "never says Jennifer will call");
  assert.match(m.html, /we do not call on your behalf/i);
});

test("emailPractice: subject is exactly this text for every request, no tiering by plan", async () => {
  for (const extra of [{}, { payment: "self-pay" }, { providerPractice: "" }]) {
    mailCalls.length = 0;
    const r = await emailPractice(s, Object.assign(rec(), extra), "office@rwfamilypractice.com");
    assert.equal(r.ok, true);
    assert.equal(mailCalls[0].subject, "WSMN client/patient requesting to be contacted or need appointment");
  }
});

test("notifySentinelOfLead: posts practice, doctor/attorney and state to Sentinel's own chat, from Jennifer Moreau's profile", async () => {
  await notifySentinelOfLead(rec());
  const chat = await s.get("chat-sentinel", { type: "json" });
  assert.equal(chat.length, 1);
  assert.equal(chat[0].from, "jennifer-moreau");
  assert.match(chat[0].text, /RW Family Practice/);
  assert.match(chat[0].text, /Dr\. Darsine/);
  assert.match(chat[0].text, /Miami, FL/);
  assert.match(chat[0].text, /verify/);
});

test("notifySentinelOfLead: a failure never throws (swallowed, so a missed notification can't break the lead email)", async () => {
  await assert.doesNotReject(notifySentinelOfLead(null));
});

test("central.mjs no longer exports any calling capability -- email only, no more tiering", async () => {
  const mod = await import("../central.mjs");
  assert.equal(mod.placeCentralCall, undefined, "the old booking-call function is gone");
  assert.equal(mod.openNow, undefined);
  assert.equal(mod.liveOn, undefined);
});

test("central-request.mjs: email-only, every request is kind \"lead\", no call branch left, Sentinel is notified", () => {
  const src = fs.readFileSync(new URL("../../functions/central-request.mjs", import.meta.url), "utf8");
  assert.ok(!/placeCentralCall/.test(src), "no more booking-call code path");
  assert.ok(!/kind === "call"/.test(src), "no more call-vs-lead tiering");
  assert.match(src, /notifySentinelOfLead/);
  assert.match(src, /providerPractice/);
});
