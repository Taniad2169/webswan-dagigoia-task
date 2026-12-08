import test from "node:test";
import assert from "node:assert/strict";
import { e164, dayKeyNY, dialedKey, dialedMarker, findActiveCallback, dedupeDueByPhone, dialedTodayDecision, claimEntry, mergePatchesById } from "../callback-dedupe.mjs";

const cb = (o) => ({ id: "cb_1", agent: "jenna", phone: "(315) 735-0131", status: "scheduled", callAt: "2026-12-07T15:00:00Z", ...o });

test("dialed key format matches voice-calls.mjs (dialed-<YYYY-MM-DD> in New York time)", () => {
  assert.equal(dayKeyNY(new Date("2026-12-07T03:00:00Z")), "2026-12-06");
  assert.equal(dialedKey(new Date("2026-12-07T15:00:00Z")), "dialed-2026-12-07");
  assert.equal(dialedMarker("jenna", "+13157350131"), "cb:jenna:+13157350131");
  assert.equal(e164("315-735-0131"), "+13157350131");
  assert.equal(e164("555"), "");
});

test("findActiveCallback: same phone + same agent, scheduled or dialing only", () => {
  const list = [cb({ id: "a", status: "called" }), cb({ id: "b", agent: "jonathan" }), cb({ id: "c", phone: "+1 315 735 0131" })];
  assert.equal(findActiveCallback(list, "jenna", "3157350131").id, "c");
  assert.equal(findActiveCallback(list, "jonathan", "3157350131").id, "b");
  assert.equal(findActiveCallback([cb({ status: "dialing" })], "jenna", "3157350131").status, "dialing");
  assert.equal(findActiveCallback([cb({ status: "error" })], "jenna", "3157350131"), null);
  assert.equal(findActiveCallback(list, "jenna", "bad"), null);
});

test("dedupeDueByPhone: two entries for one number+agent -> the oldest is kept, the other is a duplicate; different agents both kept", () => {
  const due = [cb({ id: "late", callAt: "2026-12-07T15:05:00Z" }), cb({ id: "early", callAt: "2026-12-07T15:00:00Z" }), cb({ id: "other", agent: "jonathan" }), cb({ id: "diff", phone: "4155550123" })];
  const { keep, dups } = dedupeDueByPhone(due);
  assert.deepEqual(keep.map((x) => x.id).sort(), ["diff", "early", "other"]);
  assert.deepEqual(dups.map((d) => [d.entry.id, d.dupOf.id]), [["late", "early"]]);
});

test("dialedTodayDecision: go / dup / wait / force", () => {
  const now = new Date("2026-12-07T16:00:00Z");
  const marker = dialedMarker("jenna", "+13157350131");
  assert.equal(dialedTodayDecision({ entry: cb(), list: [cb()], dialed: [], now }), "go");
  assert.equal(dialedTodayDecision({ entry: cb(), list: [cb()], dialed: ["+13157350131"], now }), "wait", "Jenna: a plain number (her own autodial/start today) blocks the back-to-back callback");
  assert.equal(dialedTodayDecision({ entry: cb({ agent: "jonathan" }), list: [cb({ agent: "jonathan" })], dialed: ["+13157350131"], now }), "go", "Jonathan's booked compliance callback is never blocked by a cold call");
  assert.equal(dialedTodayDecision({ entry: cb(), list: [cb()], dialed: [marker], now }), "wait");
  const sibling = cb({ id: "cb_0", status: "called", calledAt: "2026-12-07T15:30:00Z" });
  assert.equal(dialedTodayDecision({ entry: cb(), list: [sibling, cb()], dialed: [marker], now }), "dup");
  assert.equal(dialedTodayDecision({ entry: cb({ force: true }), list: [sibling], dialed: [marker], now }), "go");
  assert.equal(dialedTodayDecision({ entry: cb(), list: [sibling], dialed: [marker], now, force: true }), "go");
});

test("claimEntry: only a still-scheduled entry in the FRESH list can be claimed (second run cannot dial it again)", () => {
  const fresh = [cb({ id: "x" }), cb({ id: "y", status: "called" })];
  const a = claimEntry(fresh, "x", "T");
  assert.equal(a.claimed, true); assert.equal(a.list[0].status, "dialing"); assert.equal(a.list[0].dialingAt, "T"); assert.equal(fresh[0].status, "scheduled", "input not mutated");
  assert.equal(claimEntry(a.list, "x", "T2").claimed, false, "already dialing");
  assert.equal(claimEntry(fresh, "y", "T").claimed, false, "already called");
  assert.equal(claimEntry(fresh, "gone", "T").claimed, false);
});

test("mergePatchesById: merges by id into the fresh list, keeps entries added meanwhile, never resurrects a scheduled entry", () => {
  const fresh = [cb({ id: "a", status: "called", callId: "k1" }), cb({ id: "b" }), cb({ id: "new_since_read" })];
  const patches = new Map([["a", { status: "scheduled", note: "stale" }], ["b", { status: "called", callId: "k2" }], ["gone", { status: "called" }]]);
  const out = mergePatchesById(fresh, patches);
  assert.equal(out.length, 3);
  assert.equal(out[0].status, "called", "stale write did not resurrect a dialed entry");
  assert.equal(out[0].note, "stale"); assert.equal(out[0].callId, "k1");
  assert.deepEqual([out[1].status, out[1].callId], ["called", "k2"]);
  assert.equal(out[2].id, "new_since_read");
  assert.equal(mergePatchesById(fresh, { b: { jreportedAt: "t" } })[1].jreportedAt, "t", "plain objects work too (jonathan-after-call)");
});

test("mergePatchesById: a stale skipped/error patch cannot erase a fresh dialing/called", () => {
  const fresh = [{ id: "a", status: "called" }, { id: "b", status: "dialing" }, { id: "c", status: "scheduled" }];
  const out = mergePatchesById(fresh, { a: { status: "error", note: "x" }, b: { status: "skipped" }, c: { status: "skipped" } });
  assert.deepEqual(out.map((x) => x.status), ["called", "dialing", "skipped"]);
});
