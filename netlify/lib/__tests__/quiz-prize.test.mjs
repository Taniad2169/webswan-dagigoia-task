import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanClaim, applyClaim, spotsLeft, handleQuizAction, claimNoticeText, blankClaims, QUIZ_MONTHLY_CAP, QUIZ_WIN_MIN, QUIZ_TOTAL } from "../game-tracker.mjs";
import { addPaymentNote, paymentText } from "../payment-watch.mjs";

const T0 = Date.parse("2026-12-10T20:00:00Z");
const ok = (o = {}) => Object.assign({ name: "Dr. Ann Lee", email: "Ann@Clinic.com", phone: "(813) 555-0142", consent: true, score: 7, total: 11, ms: 120000 }, o);
let n = 0; const id = () => "id" + (++n);
const mem = () => { const m = { claims: null, chat: [], io: null }; m.io = { getClaims: async () => m.claims, setClaims: async (x) => { m.claims = x; }, getChat: async () => m.chat, setChat: async (x) => { m.chat = x; } }; return m; };

test("quiz prize: 5 right out of 11 wins; 4 does not; all 11 questions count", () => {
  assert.equal(QUIZ_WIN_MIN, 5); assert.equal(QUIZ_TOTAL, 11); assert.equal(QUIZ_MONTHLY_CAP, 5);
  assert.ok(!cleanClaim(ok({ score: 5 })).error, "5 of 11 wins");
  assert.ok(!cleanClaim(ok({ score: 11 })).error, "11 of 11 wins");
  assert.match(cleanClaim(ok({ score: 4 })).error, /at least 5/);
  assert.ok(cleanClaim(ok({ total: 10 })).error, "must be the 11-question quiz");
});

test("cleanClaim: needs name, real email, phone, consent; honeypot and too-fast quiz rejected; email lower-cased", () => {
  assert.equal(cleanClaim(ok()).email, "ann@clinic.com");
  assert.ok(cleanClaim(ok({ name: "A" })).error);
  assert.ok(cleanClaim(ok({ email: "nope" })).error);
  assert.ok(cleanClaim(ok({ phone: "123" })).error);
  assert.ok(cleanClaim(ok({ consent: false })).error);
  assert.ok(cleanClaim(ok({ consent: "yes" })).error, "consent must be a real true");
  assert.ok(cleanClaim(ok({ website: "http://spam" })).error, "honeypot");
  assert.ok(cleanClaim(ok({ ms: 5000 })).error, "faster than a human could read 11 questions");
  assert.ok(!/[<>]/.test(cleanClaim(ok({ name: "<b>Ann</b>" })).name), "no markup kept");
});

test("applyClaim: at most 5 winners per calendar month, duplicates refused, a new month opens 5 more spots", () => {
  let st = blankClaims();
  for (let i = 1; i <= 5; i++) {
    const r = applyClaim(st, cleanClaim(ok({ email: "p" + i + "@x.com", phone: "813555010" + i })), T0, id);
    assert.equal(r.status, "ok"); assert.equal(r.n, i); st = r.state;
  }
  assert.equal(spotsLeft(st, T0), 0);
  assert.equal(applyClaim(st, cleanClaim(ok({ email: "p6@x.com", phone: "8135550106" })), T0, id).status, "full", "6th is refused");
  assert.equal(applyClaim(st, cleanClaim(ok({ email: "p1@x.com", phone: "8139999999" })), T0, id).status, "duplicate", "same email twice");
  assert.equal(applyClaim(st, cleanClaim(ok({ email: "z@x.com", phone: "8135550101" })), T0, id).status, "duplicate", "same phone twice");
  const nextMonth = Date.parse("2027-01-05T20:00:00Z");
  assert.equal(spotsLeft(st, nextMonth), 5);
  assert.equal(applyClaim(st, cleanClaim(ok({ email: "n@x.com", phone: "8135550199" })), nextMonth, id).status, "ok");
});

test("handleQuizAction end to end: spots, claim saves + notes Dispatch, full, errors; a chat failure does not lose the claim", async () => {
  const m = mem();
  assert.deepEqual((await handleQuizAction({ action: "quiz_spots" }, T0, m.io, id)).body, { ok: true, left: 5, cap: 5 });
  const bad = await handleQuizAction(Object.assign({ action: "quiz_claim" }, ok({ consent: false })), T0, m.io, id);
  assert.equal(bad.status, 400); assert.equal(m.claims, null, "a bad claim stores nothing");
  const r = await handleQuizAction(Object.assign({ action: "quiz_claim" }, ok()), T0, m.io, id);
  assert.equal(r.status, 200); assert.equal(r.body.saved, true); assert.equal(r.body.left, 4);
  assert.equal(m.claims.claims[0].status, "pending");
  assert.equal(m.chat.length, 1); assert.equal(m.chat[0].kind, "game-claim");
  assert.match(m.chat[0].text, /QUIZ WINNER CLAIM 1 of 5/); assert.match(m.chat[0].text, /RESERVATION/);
  const m2 = mem(); m2.io.setChat = async () => { throw new Error("blob down"); };
  const r2 = await handleQuizAction(Object.assign({ action: "quiz_claim" }, ok()), T0, m2.io, id);
  assert.equal(r2.body.saved, true); assert.equal(m2.claims.claims.length, 1);
});

test("function wiring: claim actions are origin-checked and the stats read is still owner-only", () => {
  const f = fs.readFileSync(new URL("../../functions/game-ping.mjs", import.meta.url), "utf8");
  assert.ok(f.indexOf('if (!ORIGINS.includes(o)) return reply(403') < f.indexOf('b.action === "quiz_claim"'), "origin check runs first");
  assert.match(f, /action === "stats"[\s\S]{0,200}verifyOwner/);
});

test("payment note: one Dispatch note per payment even though Stripe fires several events", () => {
  const p = { amount: 698, currency: "USD", desc: "Sentinell DIY landing page", email: "Pay@Shop.com" };
  const a = addPaymentNote([], p, T0, id); assert.equal(a.added, true);
  assert.match(a.chat[0].text, /^💰 Payment received: \$698\.00 USD for Sentinell DIY landing page from Pay@Shop\.com/);
  const b = addPaymentNote(a.chat, p, T0 + 20e3, id); assert.equal(b.added, false, "the second event for the same payment is skipped");
  assert.equal(addPaymentNote(a.chat, Object.assign({}, p, { amount: 199 }), T0 + 20e3, id).added, true, "a different amount is a new payment");
  assert.equal(addPaymentNote(a.chat, p, T0 + 10 * 60e3, id).added, true, "same payer much later is a new payment");
  assert.ok(!/[<>]/.test(paymentText({ amount: 1, desc: "<script>" }, T0)));
  const f = fs.readFileSync(new URL("../../functions/stripe-payment-notify.mjs", import.meta.url), "utf8");
  assert.match(f, /addPaymentNote/); assert.ok(f.indexOf("verifyStripeSignature(rawBody") < f.indexOf("addPaymentNote("), "the note is written only after the signature check");
});
