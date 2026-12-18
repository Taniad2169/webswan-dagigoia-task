import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanApplication, applicationNote, applicationEmail } from "../mache-application.mjs";
import { SOURCES } from "../activity-stats.mjs";

const T = Date.parse("2026-12-18T20:00:00Z");
const good = () => ({ businessName: "Teezee Tasty Cuisine", ownerName: "Marie Jean", address: "12 Main St, Brooklyn NY 11201", phone: "(718) 555-0142", email: "Marie@Example.com", years: "6 years",
  license: "Yes", entity: ["LLC", "Solopreneur"], review: "Yes", reviewUrl: "https://g.page/r/abc123/review", ads: "Other", adsOther: "Flyers at church", locs: "Yes", locAddr: "40 Flatbush Ave Brooklyn", consent: true, hp: "" });
const run = (patch) => cleanApplication(Object.assign(good(), patch), T, "id1");

test("a complete application is accepted and normalised", () => {
  const { rec, error } = run({}); assert.equal(error, undefined);
  assert.equal(rec.email, "marie@example.com"); assert.deepEqual(rec.entity, ["LLC", "Solopreneur"]); assert.equal(rec.status, "applied");
});
test("every required field is enforced", () => {
  for (const [k, v] of [["businessName", ""], ["ownerName", "x"], ["address", "123"], ["phone", "123"], ["email", "nope"], ["years", ""], ["license", ""], ["entity", []], ["review", ""], ["ads", ""], ["locs", ""], ["consent", false]])
    assert.ok(run({ [k]: v }).error, k);
});
test("Google review link is required only when they have reviews, and must be a link", () => {
  assert.ok(run({ review: "Yes", reviewUrl: "" }).error); assert.ok(run({ review: "Yes", reviewUrl: "not a link" }).error);
  const r = run({ review: "No", reviewUrl: "https://ignored.example.com" }).rec; assert.equal(r.reviewUrl, "");
});
test("'Other' advertising needs text and is capped at 50 characters; other answers drop it", () => {
  assert.ok(run({ ads: "Other", adsOther: "" }).error);
  assert.equal(run({ ads: "Other", adsOther: "x".repeat(80) }).rec.adsOther.length, 50);
  assert.equal(run({ ads: "Website", adsOther: "leftover" }).rec.adsOther, "");
  assert.ok(run({ ads: "Made up" }).error);
});
test("other location address is required when Yes and capped at 100 characters; dropped when No", () => {
  assert.ok(run({ locs: "Yes", locAddr: "" }).error);
  assert.equal(run({ locs: "Yes", locAddr: "a".repeat(150) }).rec.locAddr.length, 100);
  assert.equal(run({ locs: "No", locAddr: "ignored" }).rec.locAddr, "");
});
test("entity choices are limited to LLC, Corp, Solopreneur and de-duplicated", () => {
  assert.deepEqual(run({ entity: ["Corp", "Corp", "Pirate"] }).rec.entity, ["Corp"]);
  assert.ok(run({ entity: ["Pirate"] }).error);
});
test("the hidden honeypot field quietly stops bots, and markup is stripped from text", () => {
  assert.equal(run({ hp: "I am a bot" }).honeypot, true);
  assert.ok(!/[<>]/.test(run({ businessName: "<b>Shop</b>" }).rec.businessName));
});
test("Dispatch note and email carry the details, the next step, and escape HTML", () => {
  const rec = run({ businessName: "A & B <Co>" }).rec, n = applicationNote(rec), e = applicationEmail(rec);
  assert.match(n, /Mache Aytien Global application/); assert.match(n, /Marie Jean/); assert.match(n, /\$125/); assert.match(n, /Flyers at church/);
  assert.ok(e.includes("A &amp; B") && !e.includes("<Co>")); assert.match(e, /certified developer that created the platform, not its owner/);
});
test("function: public origin only, owner-only list, honeypot, counted in the visitor numbers, and not scheduled", () => {
  const f = fs.readFileSync(new URL("../../functions/mache-application.mjs", import.meta.url), "utf8");
  assert.ok(/ORIGINS = \["https:\/\/taniad2169\.github\.io"\]/.test(f) && /!ORIGINS\.includes\(o\)\) return reply\(403/.test(f));
  assert.ok(/action === "list"\) \{ \/\/ owner only[\s\S]*verifyOwner/.test(f));
  assert.ok(/logActivity\("mache_application"/.test(f) && SOURCES.mache_application);
  assert.ok(!/export const config/.test(f));
});
