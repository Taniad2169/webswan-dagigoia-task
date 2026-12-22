import test from "node:test";
import assert from "node:assert/strict";
import { handleDemoPing, trialStatus, TRIAL_DAYS, TRIAL_ENDS } from "../swandesk-demo.mjs";
import { WATCH_KIND } from "../sentinell-watch.mjs";

const mk = () => { const db = {}, chat = []; return { chat, io: { getRec: async (i) => db[i], setRec: async (i, x) => { db[i] = x; }, getChat: async () => chat.slice(), setChat: async (x) => { chat.length = 0; chat.push(...x); } } }; };
const T = Date.parse("2026-12-18T17:00:00Z");

test("first open starts the 7-day trial and notes Dispatch with the prospect's label", async () => {
  const { io, chat } = mk();
  const r = await handleDemoPing({ id: "lqfD1UuG" }, T, io, "n1");
  assert.equal(r.status, 200); assert.equal(r.body.firstOpen, true); assert.equal(r.body.daysLeft, Math.ceil((TRIAL_ENDS.lqfD1UuG - T) / 86400000)); assert.equal(r.body.expired, false); // her link is extended to Dec 31
  assert.equal(chat.length, 1); assert.equal(chat[0].kind, WATCH_KIND);
  assert.match(chat[0].text, /STARTED/); assert.match(chat[0].text, /Dastine/);
});
test("a re-open inside 30 minutes counts but does not spam Dispatch; a later one notes again", async () => {
  const { io, chat } = mk();
  await handleDemoPing({ id: "lqfD1UuG" }, T, io, "n1");
  await handleDemoPing({ id: "lqfD1UuG" }, T + 5 * 60000, io, "n2");
  assert.equal(chat.length, 1);
  await handleDemoPing({ id: "lqfD1UuG" }, T + 3 * 3600000, io, "n3");
  assert.equal(chat.length, 2); assert.match(chat[1].text, /opened again/); assert.match(chat[1].text, /Open #3/);
});
test("trial ends 7 days after the first open", () => {
  assert.equal(trialStatus({ first: T }, T + 6 * 86400000).expired, false);
  assert.equal(trialStatus({ first: T }, T + 7 * 86400000).expired, true);
});
test("bad ids are rejected and nothing is stored", async () => {
  const { io, chat } = mk();
  for (const id of ["", "a", "x y", "<script>", 5, undefined]) assert.equal((await handleDemoPing({ id }, T, io, "n")).status, 400);
  assert.equal(chat.length, 0);
});
test("a failing chat store never fails the visitor", async () => {
  const { io } = mk(); io.setChat = async () => { throw new Error("blob down"); };
  assert.equal((await handleDemoPing({ id: "abcd1234" }, T, io, "n")).status, 200);
});
test("function file: owner-origin only, no IP/name/email read, not scheduled", async () => {
  const fs = await import("node:fs"); const s = fs.readFileSync(new URL("../../functions/swandesk-demo-ping.mjs", import.meta.url), "utf8");
  assert.ok(!/export const config/.test(s)); assert.ok(!/x-nf-client-connection-ip|email|phone/i.test(s)); assert.ok(/!ORIGINS\.includes\(o\)\) return reply\(403/.test(s));
});

test("Dr. Darsine's link runs until Thu Dec 31 11:59 PM Pacific, other links keep 7 days", () => {
  const end = TRIAL_ENDS.lqfD1UuG;
  assert.equal(new Date(end).toISOString(), "2027-01-01T07:59:00.000Z");
  const first = Date.parse("2026-12-24T18:00:00Z");
  assert.equal(trialStatus({ first }, end - 60000, "lqfD1UuG").expired, false);
  assert.equal(trialStatus({ first }, end + 60000, "lqfD1UuG").expired, true);
  // a different link is unchanged
  assert.equal(trialStatus({ first }, first + 6 * 86400000, "abcd1234").expired, false);
  assert.equal(trialStatus({ first }, first + 7 * 86400000, "abcd1234").expired, true);
});
