import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CLIENT_MONTHLY_IMAGES, PERIOD_MS, newClientCode, cleanCode, imagesLeft, countPiece, limitBlockText } from "../rosie-clients.mjs";
import { ROSIE_PRICE_LINE } from "../../functions/rosie-builder.mjs";

test("client codes are RZ- plus 6 unambiguous characters and only valid ones are accepted", () => {
  for (let i = 0; i < 200; i++) { const c = newClientCode(); assert.equal(cleanCode(c), c); assert.ok(!/[01OI]/.test(c.slice(3))); }
  assert.equal(cleanCode("rz-abcdef"), "RZ-ABCDEF".replace("RZ-ABCDEF", "RZ-ABCDEF"));
  assert.equal(cleanCode("RZ-ABC0EF"), ""); assert.equal(cleanCode("../x"), ""); assert.equal(cleanCode(""), "");
});
test("8 monthly images first, then credits, then zero", () => {
  const r = { periodStart: 1000, used: 0, credits: 2 }; const now = 1000 + 5;
  assert.equal(imagesLeft(r, now), 10);
  for (let i = 0; i < 8; i++) countPiece(r, now);
  assert.equal(r.used, 8); assert.equal(r.credits, 2); assert.equal(imagesLeft(r, now), 2);
  countPiece(r, now); countPiece(r, now);
  assert.equal(r.credits, 0); assert.equal(imagesLeft(r, now), 0);
  countPiece(r, now); assert.equal(r.credits, 0); assert.equal(r.used, 8, "never counts past the limit");
});
test("the 8 renew after 30 days but credits are never touched or lost", () => {
  const r = { periodStart: 1000, used: 8, credits: 3 };
  assert.equal(imagesLeft(r, 1000 + PERIOD_MS - 1), 3);
  assert.equal(imagesLeft(r, 1000 + PERIOD_MS), 8 + 3);
  assert.equal(r.used, 0); assert.equal(r.credits, 3);
});
test("limit message names the price, credits never expire, and the renew date", () => {
  const t = limitBlockText({ periodStart: Date.UTC(2026, 11, 18, 20), credits: 0 }, "en");
  assert.match(t, /all 8 images/); assert.match(t, /\$25 each, or 5 for \$99/); assert.match(t, /never expire/); assert.match(t, /January 17/);
  assert.match(limitBlockText({ periodStart: Date.now(), credits: 0 }, "es"), /Ya usaste las 8/);
  assert.ok(!/299/.test(t));
});
test("plan wording says 8 images (not ad sets) and the server wires the limit before the trial gate", () => {
  assert.equal(CLIENT_MONTHLY_IMAGES, 8);
  assert.ok(!/ad sets/.test(ROSIE_PRICE_LINE));
  const src = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.ok(src.indexOf("imagesLeft(client) <= 0") < src.indexOf("const trialOver"), "limit check runs before the trial gate");
  assert.match(src, /client_create/); assert.match(src, /verifyOwner\(req\)/);
  assert.match(src, /if \(sp\.done && client\) \{ countPiece\(client\)/);
  const w = fs.readFileSync(new URL("../../../diy-starter/index.html", import.meta.url), "utf8");
  assert.match(w, /client: clientCode/);
});

import { ROSIE_DIY_PRICES, ROSIE_DIY_LINE, ROSIE_SWANDESK_NOTE, trialBlockText } from "../../functions/rosie-builder.mjs";
test("Rosie DIY is pay as you go with Clara's prices, and the SwanDesk plan is a soft, informational mention", () => {
  assert.deepEqual(ROSIE_DIY_PRICES, { image: 75, videoScript: 95, blog: 65, slides: 35, ownVideo: 85, pack: 225 });
  for (const n of ["$75", "$95", "$65", "$35", "$85", "$225", "no subscription"]) assert.ok(ROSIE_DIY_LINE.includes(n), n);
  assert.match(ROSIE_SWANDESK_NOTE, /SwanDesk AI/); assert.match(ROSIE_SWANDESK_NOTE, /\$349\/month/);
  const t = trialBlockText("en");
  assert.match(t, /\$75/); assert.match(t, /\$349/); assert.match(t, /Tania/); assert.ok(!/299/.test(t));
  assert.match(trialBlockText("es"), /\$225/);
  const src = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.match(src, /SUBSCRIPTION, MENTIONED NATURALLY/);
  assert.match(src, /never repeat it, never use it as a closing line, never add urgency/);
});
