import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { sentinelAmount, validAudit, AUDIT_PRICES, makeSentinelPayLink, profileForPrompt, lookupBusiness } from "../../functions/sentinel-builder.mjs";

const src = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");

test("price table lives on the server: design, +compliance, +audit tiers, never a model-chosen amount", () => {
  assert.equal(AUDIT_PRICES.compliance, 799); assert.equal(AUDIT_PRICES.full, 1099);
  assert.equal(sentinelAmount(false, "").dollars, 698);
  assert.equal(sentinelAmount(true, "").dollars, 1097);            // unchanged from before
  assert.equal(sentinelAmount(false, "compliance").dollars, 1497);
  assert.equal(sentinelAmount(false, "full").dollars, 1797);
  assert.equal(sentinelAmount(true, "full").dollars, 2196);
  assert.equal(sentinelAmount(false, "9999").dollars, 698);         // junk from the model is ignored
  assert.equal(validAudit("full"), "full"); assert.equal(validAudit("x"), "");
});

test("the Stripe link is created at the server-computed total with the audit named on the invoice", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_x";
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => { calls.push({ url: String(url), body: new URLSearchParams(o.body).toString() }); return new Response(JSON.stringify({ id: "price_1", url: "https://buy.stripe.com/x" }), { status: 200 }); };
  try {
    const link = await makeSentinelPayLink({ businessName: "Smith Dental", email: "a@b.com" }, "sess1", true, "full");
    assert.equal(link.amount, 2196); assert.equal(link.audit, "full");
    const price = new URLSearchParams(calls[0].body);
    assert.equal(price.get("unit_amount"), "219600");
    assert.match(price.get("product_data[name]"), /Full Compliance \+ Website Analysis Report/);
    const pl = new URLSearchParams(calls[1].body);
    assert.match(pl.get("invoice_creation[invoice_data][description]"), /\$1,099\) -- \$2,196 total/);
    assert.equal(pl.get("metadata[audit]"), "full");
  } finally { globalThis.fetch = real; }
});

test("business lookup needs a server key; without one it returns no Google data, and domain age is only a floor", async () => {
  delete process.env.GOOGLE_PLACES_API_KEY;
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => String(u).startsWith("https://rdap.org/") ? new Response(JSON.stringify({ events: [{ eventAction: "registration", eventDate: "2015-03-01T00:00:00Z" }] }), { status: 200 }) : new Response("no", { status: 500 });
  try {
    const b = await lookupBusiness("Smith Dental", "Tampa, FL", "https://www.smithdental.com");
    assert.equal(b.found, false); assert.equal(b.domainSince, 2015);
    assert.match(profileForPrompt(b), /at least \d+ years -- a FLOOR/);
    assert.equal(await lookupBusiness("X", "Y", ""), null);
  } finally { globalThis.fetch = real; }
});

test("prompt: how-it-works + laptop tip, profile use, audit offer with the two exact tiers, and the payment wording", () => {
  assert.match(src, /laptop or desktop computer, not a tablet or cell phone/);
  assert.match(src, /compliment their reviews and rating/);
  assert.match(src, /Full Compliance Report \(\$799\)/);
  assert.match(src, /Full Compliance \+ Website Analysis Report \(\$1,099/);
  assert.match(src, /NEVER describe it as a "tech issue"/);
  assert.match(src, /delivered only after payment clears, never in this chat/);
});
