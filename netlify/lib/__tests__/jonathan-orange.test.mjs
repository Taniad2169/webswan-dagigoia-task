// Dec 5 2026: regression test for the CEO's Dec 4 correction -- "Orange must mean a confirmed CEO
// appointment, not simply an interested prospect." confirmedAppointment() is the one authoritative check: it
// looks at the real `bookings` record, never the AI's read of interest off a transcript.
import test from "node:test";
import assert from "node:assert/strict";
import { confirmedAppointment } from "../../functions/jonathan-after-call.mjs";

function mockStore(bookings) {
  return { get: async (key) => (key === "bookings" ? bookings : null) };
}

test("confirmedAppointment: finds a real booking for this lead, placed after the call started", async () => {
  const sinceIso = "2026-12-04T18:00:00.000Z";
  const bookings = [{ leadId: "lead-1", phone: "5551234567", start: "2026-12-10T20:00:00.000Z", at: Date.parse("2026-12-04T18:05:00.000Z") }];
  const found = await confirmedAppointment(mockStore(bookings), "lead-1", "5551234567", sinceIso);
  assert.ok(found, "a booking matching the lead id, timestamped after the call, must be found");
});

test("confirmedAppointment: an interest-only call with NO real booking returns null (never guesses orange)", async () => {
  const sinceIso = "2026-12-04T18:00:00.000Z";
  const found = await confirmedAppointment(mockStore([]), "lead-1", "5551234567", sinceIso);
  assert.equal(found, null);
});

test("confirmedAppointment: a STALE booking from before this call (e.g. the original onboarding slot) does not count", () => {
  return (async () => {
    const sinceIso = "2026-12-04T18:00:00.000Z"; // the call started at 18:00
    const bookings = [{ leadId: "lead-1", phone: "5551234567", start: "2026-11-01T20:00:00.000Z", at: Date.parse("2026-11-01T12:00:00.000Z") }]; // booked weeks earlier
    const found = await confirmedAppointment(mockStore(bookings), "lead-1", "5551234567", sinceIso);
    assert.equal(found, null, "a booking older than the call's own start time must never count as 'confirmed by this call'");
  })();
});

test("confirmedAppointment: falls back to matching by phone when the lead has no id on file", async () => {
  const sinceIso = "2026-12-04T18:00:00.000Z";
  const bookings = [{ leadId: "", phone: "(555) 123-4567", start: "2026-12-10T20:00:00.000Z", at: Date.parse("2026-12-04T18:05:00.000Z") }];
  const found = await confirmedAppointment(mockStore(bookings), "", "5551234567", sinceIso);
  assert.ok(found, "phone-number match (normalized to 10 digits) must work even with no leadId");
});

test("confirmedAppointment: a booking for a DIFFERENT lead/phone is never matched", async () => {
  const sinceIso = "2026-12-04T18:00:00.000Z";
  const bookings = [{ leadId: "someone-else", phone: "5559999999", start: "2026-12-10T20:00:00.000Z", at: Date.parse("2026-12-04T18:05:00.000Z") }];
  const found = await confirmedAppointment(mockStore(bookings), "lead-1", "5551234567", sinceIso);
  assert.equal(found, null);
});

test("confirmedAppointment: a broken/throwing store never crashes the caller -- returns null", async () => {
  const brokenStore = { get: async () => { throw new Error("blobs unavailable"); } };
  const found = await confirmedAppointment(brokenStore, "lead-1", "5551234567", "2026-12-04T18:00:00.000Z");
  assert.equal(found, null);
});
