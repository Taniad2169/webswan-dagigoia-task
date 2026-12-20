import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ROSIE_PRICING, ROSIE_PRICE_LINE, splitPieceMarker, trialBlockText } from "../../functions/rosie-builder.mjs";

const src = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");

test("Rosie's price, allowance and credits are exactly what Tania and Clara settled (Dec 17 2026)", () => {
  assert.equal(ROSIE_PRICING.monthly, 349);
  assert.equal(ROSIE_PRICING.adSetsPerMonth, 8);
  assert.equal(ROSIE_PRICING.variantsPerAdSet, 3);
  assert.equal(ROSIE_PRICING.extraAdSet, 25);
  assert.deepEqual(ROSIE_PRICING.extraPack, { count: 5, price: 99 });
  assert.equal(ROSIE_PRICING.trialPieces, 0, "Rosie DIY has NO free finished piece (Tania, Dec 19 2026) -- the one free piece is SwanDesk AI's 7-day trial");
  assert.match(ROSIE_PRICE_LINE, /\$349\/month/);
  assert.match(ROSIE_PRICE_LINE, /up to 8 images/);
  assert.match(ROSIE_PRICE_LINE, /extra credits/);
  assert.match(ROSIE_PRICE_LINE, /\$25 each, or 5 for \$99/);
  assert.match(ROSIE_PRICE_LINE, /never expire/);
  assert.ok(!/299/.test(ROSIE_PRICE_LINE), "the discount floor is internal -- never shown to visitors");
});

test("the piece marker is stripped before the visitor sees it, and a long finished piece counts even without the marker", () => {
  const a = splitPieceMarker("Here is your script...\n[[PIECE_DONE]]");
  assert.equal(a.done, true); assert.ok(!a.text.includes("[[PIECE_DONE]]"));
  assert.equal(splitPieceMarker("Tell me about your business and I'll write you something.").done, false);
  assert.equal(splitPieceMarker("x".repeat(1600)).done, true);
});

test("once the trial piece is used the visitor is blocked with the price, in English or Spanish, and told how to pay", () => {
  for (const lang of ["en", "es", "ht", undefined]) {
    const t = trialBlockText(lang);
    assert.match(t, /\$349/); assert.match(t, /\$25/); assert.match(t, /\$99/);
    assert.match(t, /Tania/);
  }
  assert.match(trialBlockText("en"), /add it to Your order/);
  assert.doesNotMatch(trialBlockText("en"), /free piece/i, "DIY must never promise a free piece");
});

test("the gate runs BEFORE the AI is called, never blocks a signed-in founder, and counts only non-founder pieces", () => {
  const gate = src.indexOf("trialOver"), ai = src.indexOf("askAI(ROSIE_PROVIDER");
  assert.ok(gate > 0 && ai > gate, "block check must come before the AI call so a blocked visitor costs nothing");
  // Dec 18 2026: a paying client (private code) is counted by the plan limit instead of the trial; a founder is never either.
  assert.match(src, /!founder && !client && !session\.paid && \(\(\(session\.pieces \|\| 0\) > 0 && \(session\.pieces \|\| 0\) >= ROSIE_PRICING\.trialPieces/);
  assert.match(src, /const clientCode = founder \? "" : cleanCode\(b\.client\)/);
  assert.match(src, /else if \(sp\.done && !founder\)/);
  assert.match(src, /TRIAL_IP_CAP/);
});

test("Rosie's prompt states the real price and the one-piece rule, and no longer says the price is unknown", () => {
  assert.ok(!/you do not know a price yet/.test(src));
  assert.match(src, /NO FREE FINISHED PIECE ON THIS PAGE/);
  assert.match(src, /never mention it, and never offer a discount/);
});

test("the Rosie widget sends the founder token and shows the sign-up form when blocked", () => {
  const html = fs.readFileSync(new URL("../../../diy-starter/index.html", import.meta.url), "utf8");
  assert.match(html, /if \(d\.blocked\) leadBox\.style\.display = 'flex'/);
  assert.match(html, /\$349\/month<\/b>/);
});
