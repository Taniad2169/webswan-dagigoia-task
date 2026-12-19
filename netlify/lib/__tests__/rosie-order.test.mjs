import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ROSIE_ITEMS, cleanOrder, priceOrder, owedOrder, orderSummary } from "../rosie-order.mjs";
import { ROSIE_DIY_PRICES } from "../../functions/rosie-builder.mjs";

test("server price list matches Clara's approved DIY prices", () => {
  const p = Object.fromEntries(Object.entries(ROSIE_ITEMS).map(([k, v]) => [k, v.price]));
  assert.deepEqual(p, { image: 75, videoScript: 95, blog: 65, slides: 35, ownVideo: 85, pack: 225 });
  assert.deepEqual(p, ROSIE_DIY_PRICES);
});
test("the browser can only name known items and sane quantities -- never an amount", () => {
  assert.deepEqual(cleanOrder({ image: 2, blog: "1", evil: 5, slides: -3, pack: 99, videoScript: 2.9, price: 1, total: 0 }), { image: 2, blog: 1, pack: 10, videoScript: 2 });
  assert.deepEqual(cleanOrder(null), {}); assert.deepEqual(cleanOrder([1, 2]), {}); assert.deepEqual(cleanOrder("image"), {});
});
test("total is charged for exactly what was picked, and a pack counts as 5 finished pieces", () => {
  const v = priceOrder({ image: 2, blog: 1, pack: 1 });
  assert.equal(v.total, 2 * 75 + 65 + 225); assert.equal(v.pieces, 2 + 1 + 5);
  assert.equal(orderSummary(v), "2 x Branded image, graphic or ad design, 1 x Blog post, 1 x DIY Content Pack (3 images, 1 video script, 1 blog post)");
  assert.equal(priceOrder({}).total, 0);
});
test("after a payment only the NEW items are owed", () => {
  assert.deepEqual(owedOrder({ image: 3, blog: 1 }, { image: 2, blog: 1 }), { image: 1 });
  assert.deepEqual(owedOrder({ image: 1 }, { image: 2 }), {});
  assert.deepEqual(owedOrder({ slides: 2 }, {}), { slides: 2 });
});
test("server wiring: prices from the server, one Stripe link, paid check unlocks, ordered pieces allow work", () => {
  const src = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.match(src, /b\.action === "order_set"/); assert.match(src, /b\.action === "order_pay"/); assert.match(src, /b\.action === "order_check"/);
  assert.match(src, /priceOrder\(owedOrder\(session\.order/);
  assert.ok(!/unit_amount: *String\(.*b\./.test(src), "no amount may come from the request");
  assert.match(src, /session\.unlocked = true/);
  assert.match(src, /ROSIE_PRICING\.trialPieces \+ orderedPieces/);
  assert.match(src, /source: "Rosie DIY"/);
});
test("widget: locked until paid, copy/print/screenshot deterrents, unlock + download after payment", () => {
  const w = fs.readFileSync(new URL("../../../diy-starter/index.html", import.meta.url), "utf8");
  for (const m of [/rz-locked/, /'copy', 'cut', 'dragstart', 'selectstart', 'contextmenu'/, /PrintScreen/, /beforeprint/, /my-rosie-work\.txt/, /order_pay/, /order_check/, /rosiepaid/]) assert.match(w, m);
});

test("locked work carries the WebSwan logo + phone watermark over everything and says it disappears after payment", () => {
  const w = fs.readFileSync(new URL("../../../diy-starter/index.html", import.meta.url), "utf8");
  assert.match(w, /id="rz-wm"/); assert.match(w, /ws-watermark-tile\.png/);
  assert.match(w, /#rosie-panel\.rz-locked #rz-wm \{ display:block; \}/);
  assert.match(w, /disappear as soon as your payment goes through/);
  assert.match(w, /the watermark is gone/);
  const png = fs.readFileSync(new URL("../../../diy-starter/ws-watermark-tile.png", import.meta.url));
  assert.equal(png.subarray(1, 4).toString(), "PNG"); assert.ok(png.length > 2000 && png.length < 200000);
  const src = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.match(src, /415 877 0687\) sits over it as a watermark -- the watermark disappears/);
});
