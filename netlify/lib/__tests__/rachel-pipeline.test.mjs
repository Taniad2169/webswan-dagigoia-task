// CEO, Dec 6 2026, her exact want: if a prospect questions Jonathan or doesn't recall the appointment, "he
// will tell them yesterday, last week, whenever Rachel set the appointment for him" -- appointmentSetAtPhrase()
// turns the real callbacks[].createdAt timestamp (written the instant Rachel's live "book" tool actually books
// the appointment -- voice-tools.mjs) into that natural phrase. These tests pin down the exact day-boundaries
// so the phrase never drifts into something invented.
import test from "node:test";
import assert from "node:assert/strict";
import { appointmentSetAtPhrase } from "../rachel-pipeline.mjs";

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
