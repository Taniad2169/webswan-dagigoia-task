import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { planDialerAdds, DISPATCH_DIALER_MAX } from "../dispatch-dialer.mjs";

const ok = { name: "Dr A", business: "A Dental", phone: "(404) 381-1840", state: "GA", vertical: "doctor", agent: "jenna" };
test("planDialerAdds: accepts a valid Jenna doctor lead and queues it", () => {
  const r = planDialerAdds([ok], { leads: [] });
  assert.equal(r.accepted.length, 1);
  assert.equal(r.accepted[0].phone, "+14043811840");
  assert.equal(r.accepted[0].status, "queued"); assert.equal(r.accepted[0].agent, "jenna");
});
test("planDialerAdds: rejects duplicates (queue, same batch, dialed today), bad phone, no state, other agents, bad vertical", () => {
  const q = { leads: [{ phone: "+14043811840", status: "called" }] };
  const r = planDialerAdds([ok, { ...ok, phone: "7706891111" }, { ...ok, phone: "7706891111" }, { ...ok, phone: "123" }, { ...ok, phone: "7706892222", state: "" }, { ...ok, phone: "7706893333", agent: "george" }, { ...ok, phone: "7706894444", vertical: "travel" }, { ...ok, phone: "7706895555" }], q, new Set(["+17706895555"]));
  assert.equal(r.accepted.length, 1);
  const why = r.rejected.map((x) => x.reason).join("|");
  for (const w of ["already in the dialer queue", "no valid US phone", "no 2-letter state", "Jenna only", "doctor or attorney", "already dialed today"]) assert.ok(why.includes(w), w);
});
test("planDialerAdds: caps a request at 50", () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ ...ok, phone: "770" + String(2000000 + i) }));
  assert.equal(planDialerAdds(many, { leads: [] }).accepted.length, DISPATCH_DIALER_MAX);
});
test("team.mjs wiring: Dispatch research trigger + DIALER ADD only when Tania asked", () => {
  const t = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.ok(/agent === "dispatch" && !b\.roleplay && !b\.voice && !site && \/\\b\(search\|find/.test(t));
  assert.ok(t.includes("planDialerAdds(items, q, recent)") && t.includes("you didn't ask me to put leads in the dialer"));
});
test("team.mjs wiring: Dispatch URL compliance check runs the scan, cookie inspection and copyright year", () => {
  const t = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.ok(t.includes('agent === "dispatch" && /\\b(copyright|ada|accessib') && t.includes("sentinelScanSite(site") && t.includes("COPYRIGHT YEAR READ FROM THE PAGE TEXT"));
  assert.ok(t.includes("never \\\"violating,\\\""));
});
import { planDialerSettings, dialerSummary } from "../dispatch-dialer.mjs";
const CUR = { days: ["mon", "tue", "wed", "thu"], start: "07:00", end: "14:00", start2: "14:00", end2: "17:30", tz: "America/Los_Angeles", perWindow: 24, agent: "rebecca", perMinute: 1 };
test("planDialerSettings: valid change keeps agent and perMinute", () => {
  const r = planDialerSettings(CUR, { start: "07:00", end: "09:00", start2: "12:00", end2: "14:00", perwindow: "50", days: "tue,wed,thu" });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.settings.days, ["tue", "wed", "thu"]); assert.equal(r.settings.perWindow, 50);
  assert.equal(r.settings.agent, "rebecca"); assert.equal(r.settings.perMinute, 1); assert.equal(r.settings.end, "09:00");
});
test("planDialerSettings: rejects Friday, bad times, overlap, unknown keys, huge perWindow", () => {
  for (const bad of [{ days: "fri" }, { start: "9am" }, { end: "06:00" }, { start2: "08:00", end2: "10:00" }, { agent: "george" }, { perwindow: "9999" }, { tz: "Mars/Base" }])
    assert.ok(planDialerSettings(CUR, bad).error, JSON.stringify(bad));
  assert.deepEqual(CUR.days, ["mon", "tue", "wed", "thu"], "input not mutated");
});
test("dialerSummary: says ON/PAUSED, windows and queued counts", () => {
  const t = dialerSummary({ paused: true, pauseReason: "x", settings: CUR, leads: [{ status: "queued", agent: "jenna", vertical: "doctor" }, { status: "called", agent: "jenna" }] });
  assert.ok(/PAUSED/.test(t) && /07:00-14:00 and 14:00-17:30/.test(t) && /1 jenna \/ doctor/.test(t));
});
test("team.mjs wiring: Perplexity only on request, dialer control only when asked, reports to Mariska", () => {
  const t = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.ok(t.includes('const wantPerplexity = /\\bperplexity\\b/i.test(text)') && t.includes('askAI("perplexity"'));
  assert.ok(t.includes("planDialerSettings(q.settings, f)") && t.includes("you didn't ask me to change the dialer"));
  assert.ok(/tellMariska = \(text\) => addMessages\("mariska"/.test(t) && (t.match(/await tellMariska\(/g) || []).length >= 3);
});
