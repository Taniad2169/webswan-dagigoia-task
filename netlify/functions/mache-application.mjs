// Mache Aytien Global business application (Tania, Dec 18 2026; payment-gated Dec 27 2026).
// Public POST from the application page (GitHub Pages); owner-only {action:"list"}.
// Dec 27 2026 (Tania: "no submission until they pay... BLOCK THEM... it is a MUST"): submitting the
// form no longer saves anything by itself. It creates a Stripe Checkout Session and the
// applicant pays on Stripe's own secure page; the application is only saved, emailed to Tania, and
// dropped into Dispatch's chat (with the payer's name and business name, so she can go complete
// their listing on Mache Ayisien Global) once Stripe has actually confirmed the payment cleared --
// either via {action:"confirm"} below, the applicant's own browser calling back the moment Stripe
// redirects them home, or the stripe-payment-notify webhook if they never come back. See
// ../lib/mache-finalize.mjs for the shared, idempotent finalize logic both paths call into.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { verifyOwner } from "../lib/auth.mjs";
import { cleanApplication } from "../lib/mache-application.mjs";
import { finalizeMacheApplication } from "../lib/mache-finalize.mjs";
import { logActivity } from "../lib/activity-stats.mjs";

const ORIGINS = ["https://taniad2169.github.io"];
const cors = (o) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization", "Vary": "Origin", "Cache-Control": "no-store"
});
const reply = (st, body, o) => new Response(JSON.stringify(body), { status: st, headers: { "Content-Type": "application/json", ...cors(o) } });

async function stripePost(secret, path, params) {
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method: "POST", headers: { Authorization: "Bearer " + secret, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString()
  });
  const data = await r.json();
  if (!r.ok) throw new Error((data.error && data.error.message) || "Stripe error");
  return data;
}
async function stripeGet(secret, path) {
  const r = await fetch("https://api.stripe.com/v1/" + path, { headers: { Authorization: "Bearer " + secret } });
  const data = await r.json();
  if (!r.ok) throw new Error((data.error && data.error.message) || "Stripe error");
  return data;
}

export default async (req, context) => {
  const o = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, o);
  let b; try { const t = await req.text(); if (t.length > 4000) return reply(413, { error: "Too big." }, o); b = JSON.parse(t); } catch (e) { return reply(400, { error: "Bad request." }, o); }
  const s = getStore({ name: "mache-applications", consistency: "strong" });

  if (b && b.action === "list") { // owner only
    try { await verifyOwner(req); } catch (e) { return reply(401, { error: "Please sign in with Google again." }, o); }
    return reply(200, { applications: (await s.get("requests", { type: "json" })) || [] }, o);
  }

  if (!ORIGINS.includes(o)) return reply(403, { error: "Not allowed from this page." }, o);

  // The applicant's own browser, right after Stripe redirects them back with a paid Checkout
  // Session. Also hit (idempotently -- see mache-finalize.mjs) by the stripe-payment-notify
  // webhook on the same event, so this still gets recorded even if they never come back here.
  if (b && b.action === "confirm") {
    const sessionId = String(b.session_id || "").trim();
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return reply(400, { error: "Missing payment session." }, o);
    const secret = process.env.STRIPE_SECRET_KEY;
    if (!secret) return reply(500, { error: "Stripe is not set up yet." }, o);
    let session;
    try { session = await stripeGet(secret, "checkout/sessions/" + encodeURIComponent(sessionId)); }
    catch (e) { return reply(502, { error: "Stripe: " + e.message }, o); }
    if (session.payment_status !== "paid") return reply(200, { ok: true, paid: false }, o);
    const result = await finalizeMacheApplication(sessionId, { amount: (session.amount_total || 0) / 100 });
    if (!result.ok) return reply(200, { ok: false, error: result.reason }, o);
    if (result.justFinalized) { try { await logActivity("mache_application", result.rec.id); } catch (e) {} }
    return reply(200, { ok: true, paid: true }, o);
  }

  // Creating the application: same honeypot + validation as before, but this now only ever creates
  // a Stripe Checkout Session. Nothing is saved, emailed, or shown to Tania until payment clears --
  // the record sits in a "mache-pending" blob, keyed by the Checkout Session id, until then.
  const r = cleanApplication(b, Date.now(), crypto.randomUUID());
  if (r.honeypot) return reply(200, { ok: true }, o); // a bot filled the hidden field: pretend it worked
  if (r.error) return reply(400, { error: r.error }, o);
  const rec = r.rec;

  try { // per-connection cap so a script cannot flood Stripe session creation; real applicants never come close
    const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "unknown";
    const key = "rl/" + crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16) + "/" + new Date().toISOString().slice(0, 13);
    const n = (await s.get(key, { type: "json" })) || 0;
    if (n >= 10) return reply(200, { ok: true, checkoutUrl: null }, o);
    await s.setJSON(key, n + 1);
  } catch (e) { /* if the counter is unavailable, still let a real applicant through to Stripe */ }

  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret) return reply(500, { error: "Stripe is not set up yet." }, o);
  try {
    const session = await stripePost(secret, "checkout/sessions", {
      mode: "payment",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][product_data][name]": "Mache Aytien Global application -- " + rec.businessName,
      "line_items[0][price_data][unit_amount]": "17500",
      "line_items[0][quantity]": "1",
      success_url: o + "/?mache_paid=1&session_id={CHECKOUT_SESSION_ID}",
      cancel_url: o + "/?mache_canceled=1",
      customer_email: rec.email,
      "metadata[kind]": "mache_application",
      "metadata[businessName]": rec.businessName.slice(0, 480),
      "metadata[ownerName]": rec.ownerName.slice(0, 480),
      "metadata[product_name]": "Mache Aytien Global application -- " + rec.businessName.slice(0, 450)
    });
    const pending = getStore({ name: "mache-pending", consistency: "strong" });
    await pending.setJSON(session.id, rec);
    return reply(200, { ok: true, checkoutUrl: session.url }, o);
  } catch (e) {
    return reply(502, { error: "Stripe: " + e.message }, o);
  }
};
