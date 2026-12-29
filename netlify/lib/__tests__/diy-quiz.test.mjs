import { test } from "node:test";
import assert from "node:assert/strict";
import * as q from "../quiz-core.mjs";

const mem = () => { const m = new Map(); return {
  get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null),
  setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); },
  delete: async (k) => { m.delete(k); },
  list: async ({ prefix }) => ({ blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }) }; };
const t0 = Date.parse("2027-01-10T20:00:00Z");
const who = (i) => ({ name: "P" + i, business: "B" + i, email: `p${i}@example.com`, agree: true });
const key = [0, 1, 2, 3, 0, 1, 2, 3, 0, 1];

test("closed until Tania saves a 10-letter answer key", async () => {
  const s = mem();
  assert.equal((await q.status(s, t0)).open, false);
  assert.ok((await q.start(s, who(1), "", t0)).error);
  assert.ok((await q.setKey(s, "ABC")).error);
  assert.ok((await q.setKey(s, "ABCDABCDAB")).ok);
  assert.equal((await q.status(s, t0)).open, true);
});

test("7 spots, then waiting list; one game per email and connection; new month reopens", async () => {
  const s = mem(); await q.setKey(s, "ABCDABCDAB");
  for (let i = 1; i <= 7; i++) assert.ok((await q.start(s, who(i), "ip" + i, t0 + i)).ok);
  assert.equal((await q.status(s, t0)).left, 0);
  const eighth = await q.start(s, who(8), "ip8", t0 + 8);
  assert.equal(eighth.full, true);
  assert.equal((await q.start(s, who(8), "ip8", t0 + 9)).person, null);
  assert.match((await q.start(s, who(1), "other", t0 + 10)).error, /already played/);
  assert.match((await q.start(s, who(9), "ip1", t0 + 11)).error, /One game per person/);
  assert.equal((await q.status(s, Date.parse("2027-02-02T20:00:00Z"))).left, 7);
});

test("places go by score then speed, only the top 3 win, one submission, late scores 0", async () => {
  const s = mem(); await q.setKey(s, "ABCDABCDAB");
  const play = async (i, right, secs) => {
    const g = await q.start(s, who(i), "ip" + i, t0);
    const answers = key.map((k, n) => (n < right ? k : (k + 1) % 4));
    const r = await q.submit(s, { ...g, answers }, t0 + secs * 1000);
    assert.ok((await q.submit(s, { ...g, answers }, t0)).error);
    return r;
  };
  await play(1, 10, 200); await play(2, 10, 100); await play(3, 5, 50); await play(4, 4, 40);
  assert.equal((await play(5, 10, 16 * 60)).score, 0);
  const r = await q.results(s, t0);
  assert.deepEqual(r.ranking.slice(0, 3).map((p) => p.name), ["P2", "P1", "P3"]);
  assert.deepEqual(r.ranking.map((p) => !!p.prize), [true, true, true, false, false]);
});

test("test code: $0, bound to the email, one design, takes no spot", async () => {
  const s = mem(); const now = t0;
  const { code } = await q.testCode(s, "Me@Example.com", now);
  assert.ok((await q.redeem(s, code, "other@example.com", "a", now)).error);
  assert.equal((await q.redeem(s, code, "me@example.com", "a", now)).setupOff, 100);
  assert.ok((await q.redeem(s, code, "me@example.com", "b", now)).error);
  assert.equal((await q.status(s, now)).left, q.SPOTS);
});

test("3rd place gets the kit, not a discount code", async () => {
  const s = mem(); await q.setKey(s, "ABCDABCDAB");
  for (const n of [1, 2, 3]) { const g = await q.start(s, who(n), "ip" + n, t0); await q.submit(s, { ...g, answers: key }, t0 + n * 1000); }
  const { codes } = await q.makeCodes(s, "2027-01", Date.parse("2027-02-01T20:00:00Z"));
  assert.match(codes[0].code, /^SW-/); assert.match(codes[1].code, /^SW-/);
  assert.match(codes[2].code, /^no code/);
});

test("winner codes: only after the month fills or ends, bound to the winner's email, one design, expiring", async () => {
  const s = mem(); await q.setKey(s, "ABCDABCDAB");
  const g = await q.start(s, who(1), "ip1", t0); await q.submit(s, { ...g, answers: key }, t0 + 60000);
  assert.ok((await q.makeCodes(s, "", t0 + 3600000)).error);
  const later = Date.parse("2027-02-01T20:00:00Z");
  const first = (await q.makeCodes(s, "2027-01", later)).codes[0].code;
  const code = (await q.makeCodes(s, "2027-01", later)).codes[0].code;
  assert.ok((await q.redeem(s, first, "p1@example.com", "a", later)).error, "old code cancelled");
  assert.ok((await q.redeem(s, code, "thief@example.com", "a", later)).error);
  assert.ok((await q.redeem(s, code, "p1@example.com", "a", later + 15 * 86400000)).error);
  assert.equal((await q.redeem(s, code.toLowerCase(), "P1@example.com", "a", later)).setupOff, 100);
  assert.ok((await q.redeem(s, code, "p1@example.com", "b", later)).error, "second design refused");
  assert.equal((await q.makeCodes(s, "2027-01", later)).codes[0].code, "already used");
});
