// CEO, Dec 6 2026, her exact want: if a prospect questions Jonathan or doesn't recall the appointment, "he
// will tell them yesterday, last week, whenever Rachel set the appointment for him" -- appointmentSetAtPhrase()
// turns the real callbacks[].createdAt timestamp (written the instant Rachel's live "book" tool actually books
// the appointment -- voice-tools.mjs) into that natural phrase. These tests pin down the exact day-boundaries
// so the phrase never drifts into something invented.
import test from "node:test";
import assert from "node:assert/strict";
import { appointmentSetAtPhrase, appointmentTimePhrase } from "../rachel-pipeline.mjs";

// "now" fixed at noon Pacific on a Thursday so every case below is unambiguous regardless of when the suite runs.
const NOW = new Date("2026-12-10T20:00:00.000Z"); // Thu Dec 10 2026, 12:00 PM PT

test("appointmentSetAtPhrase: booked earlier the same Pacific day -> \"earlier today\"", () => {
  assert.equal(appointmentSetAtPhrase("2026-12-10T17:00:00.000Z", NOW), "earlier today"); // 9 AM PT same day
});

test("appointmentSetAtPhrase: booked the previous Pacific day -> \"yesterday\"", () => {
  assert.equal(appointmentSetAtPhrase("2026-12-09T20:00:00.000Z", NOW), "yesterday");
});

test("appointmentSetAtPhrase: booked 3 days ago -> the actual weekday name", () => {
  assert.equal(appointmentSetAtPhrase("2026-12-07T20:00:00.000Z", NOW), "on Monday");
});

test("appointmentSetAtPhrase: booked 10 days ago -> \"last week\"", () => {
  assert.equal(appointmentSetAtPhrase("2026-11-30T20:00:00.000Z", NOW), "last week");
});

test("appointmentSetAtPhrase: booked over two weeks ago -> \"a little while back\"", () => {
  assert.equal(appointmentSetAtPhrase("2026-11-10T20:00:00.000Z", NOW), "a little while back");
});

test("appointmentSetAtPhrase: missing or invalid timestamp never throws, falls back safely", () => {
  assert.equal(appointmentSetAtPhrase(undefined, NOW), "a little while back");
  assert.equal(appointmentSetAtPhrase("", NOW), "a little while back");
  assert.equal(appointmentSetAtPhrase("not a date", NOW), "a little while back");
});

// CTO/CSO directive, Dec 7 2026, real call review: Jonathan's opening must reference the real BOOKED appointment
// time itself ("I have an appointment to talk to Dr. Thomas today at 10 a.m."), the opposite direction in time
// from appointmentSetAtPhrase above (when it was booked) -- this is when it's FOR. Same NOW, same day-boundary
// discipline, so the two helpers can never silently drift apart.
test("appointmentTimePhrase: later the same Pacific day -> \"today at <time>\"", () => {
  assert.equal(appointmentTimePhrase("2026-12-10T22:00:00.000Z", NOW), "today at 2 PM"); // 2 PM PT same day
});

test("appointmentTimePhrase: the next Pacific day -> \"tomorrow at <time>\"", () => {
  assert.equal(appointmentTimePhrase("2026-12-11T18:00:00.000Z", NOW), "tomorrow at 10 AM");
});

test("appointmentTimePhrase: 3 days out -> \"this <Weekday> at <time>\"", () => {
  assert.equal(appointmentTimePhrase("2026-12-13T17:00:00.000Z", NOW), "this Sunday at 9 AM");
});

test("appointmentTimePhrase: a week or more out -> full \"on <Weekday, Month Day> at <time>\"", () => {
  assert.equal(appointmentTimePhrase("2026-12-20T17:00:00.000Z", NOW), "on Sunday, Dec 20 at 9 AM");
});

test("appointmentTimePhrase: a half-hour time keeps its minutes", () => {
  assert.equal(appointmentTimePhrase("2026-12-10T22:30:00.000Z", NOW), "today at 2:30 PM");
});

test("appointmentTimePhrase: missing or invalid timestamp never throws, falls back to an empty string", () => {
  assert.equal(appointmentTimePhrase(undefined, NOW), "");
  assert.equal(appointmentTimePhrase("", NOW), "");
  assert.equal(appointmentTimePhrase("not a date", NOW), "");
});

import { isMetaRefusal } from "../rachel-pipeline.mjs";
test("isMetaRefusal: catches the Dec 8 draft text, passes a real finding", () => {
  assert.ok(isMetaRefusal("No specific finding about Family Dental Healthcare's own site at drcerio.com was provided to me for this email, so I can't name one without inventing it. Paragraph 2 needs a real, measured finding."));
  assert.ok(!isMetaRefusal("Your site loads Google Analytics and a Facebook pixel before any visitor consents, and 7 images have no alt text."));
});

test("isMetaRefusal catches Sebastien's 'I don't yet have live research' paragraph", async () => {
  const { isMetaRefusal } = await import("../rachel-pipeline.mjs");
  assert.equal(isMetaRefusal("I don't yet have live research pulled for New York specifically — and per my own rules I won't invent a statute. So I'm asking Eva to run the real lookup now."), true);
  assert.equal(isMetaRefusal("New York requires accessible websites under the ADA [ADA.gov](https://www.ada.gov/web)."), false);
});

test("paragraph 1 is written from live web search results, any state, no Perplexity", async () => {
  const { lawParagraphWithLinks } = await import("../rachel-pipeline.mjs");
  const queries = [];
  const r = await lawParagraphWithLinks({ business: "Lee Dental", state: "NY" }, async () => ({ status: 200 }), async (q) => { queries.push(q); return ""; });
  assert.equal(r.text, "");
  assert.match(r.why, /web search returned nothing/);
  assert.ok(queries.some((q) => /^NY /.test(q)) && queries.some((q) => /most website accessibility/.test(q)));
});
