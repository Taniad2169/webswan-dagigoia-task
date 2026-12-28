// Instant "someone paid" notification for ALL of Tania's Stripe Payment Links (Dec 5, 2026).
// This is a WEBHOOK: Stripe itself calls this URL the moment a payment clears -- it is never
// polled on a timer, so after the one-time deploy of this function there is no recurring cost
// beyond the handful of milliseconds Netlify bills per invocation, same as any other function
// here. Tania, Dec 5 2026: "the deploy [happens] once per clients, not every minute or 15
// minutes or anything else."
//
// Covers the main Stripe account (acct_1UP884QpxOXnAkFb, "The WebSwan") -- Julia DKN, WebSwan
// Media Network, Mache Ayisien Global, the One-Time Payment / Setup Fee links, Sentinel DIY,
// tester-setup-fee, etc. If WebSwan Media Network or WebSwan Digital Solutions turn out to be
// genuinely separate Stripe accounts (separate dashboards, not just separate restricted keys --
// see STRIPE_SECRET_KEY_MEDIA / STRIPE_SECRET_KEY_DIGITAL in create-payment-link.mjs), each one
// needs this same webhook registered separately in ITS OWN Stripe dashboard, with its own signing
// secret -- ask before assuming that's already covered.
//
// Setup (one time, in the Stripe dashboard -- see also README note in this repo's CLAUDE.md):
//   Developers > Webhooks > Add endpoint
//   URL: https://webswan-billing.netlify.app/.netlify/functions/stripe-payment-notify
//   Events: checkout.session.completed, payment_intent.succeeded, invoice.paid
//   Copy the "Signing secret" (whsec_...) into Netlify as STRIPE_WEBHOOK_SECRET.
import crypto from "node:crypto";
import { sanitizeCal, callScript } from "../lib/cal.mjs";
import { store as vsStore } from "../lib/central.mjs";
import { findLeadIdByEmail, appendDedicatedField } from "../lib/workpilot-firestore.mjs";
import { getStore } from "@netlify/blobs";
import { addPaymentNote } from "../lib/payment-watch.mjs";
import { finalizeMacheApplication } from "../lib/mache-finalize.mjs";
import { logActivity } from "../lib/activity-stats.mjs";

const TANIA_EMAIL = "thewebswann@gmail.com";
const h = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Verifies the signature Stripe sends on every webhook call, so nobody else can trigger a fake
// "you got paid" email just by POSTing to this public URL. Stripe's own scheme: HMAC-SHA256 of
// "{timestamp}.{raw body}" using the endpoint's signing secret, compared to the v1 value(s) in
// the Stripe-Signature header. Also rejects anything older than 5 minutes (replay protection).
function verifyStripeSignature(rawBody, sigHeader, secret) {
  if (!sigHeader) return false;
  const parts = Object.fromEntries(sigHeader.split(",").map((p) => { const i = p.indexOf("="); return [p.slice(0, i), p.slice(i + 1)]; }));
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const expected = crypto.createHmac("sha256", secret).update(parts.t + "." + rawBody).digest("hex");
  try { return crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(parts.v1, "hex")); } catch (e) { return false; }
}

const PAID_EVENTS = new Set(["checkout.session.completed", "payment_intent.succeeded", "invoice.paid"]);

export default async (req, context) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const rawBody = await req.text();
  const sig = req.headers.get("stripe-signature") || "";
  if (!secret || !verifyStripeSignature(rawBody, sig, secret)) {
    return new Response("Signature verification failed", { status: 400 });
  }

  let event;
  try { event = JSON.parse(rawBody); } catch (e) { return new Response("Bad payload", { status: 400 }); }
  // Ack anything we're not alerting on so Stripe doesn't keep retrying it.
  if (!PAID_EVENTS.has(event.type)) return new Response("ignored", { status: 200 });

  const obj = (event.data && event.data.object) || {};
  // checkout.session.completed can fire in modes that aren't actually paid yet (e.g. a setup-only
  // session) -- only alert once Stripe itself says payment_status is "paid".
  if (event.type === "checkout.session.completed" && obj.payment_status && obj.payment_status !== "paid") {
    return new Response("not yet paid", { status: 200 });
  }

  const amount = (obj.amount_total ?? obj.amount_paid ?? obj.amount ?? 0) / 100;
  const currency = String(obj.currency || "usd").toUpperCase();
  const email = (obj.customer_details && obj.customer_details.email) || obj.customer_email || obj.receipt_email || "";
  const desc = obj.description || (obj.metadata && obj.metadata.product_name) || "";
  const paymentLinkId = typeof obj.payment_link === "string" ? obj.payment_link : (obj.payment_link && obj.payment_link.id) || "";

  // Best-effort: the webhook must still return 200 to Stripe even if the mail bridge hiccups,
  // or Stripe will keep retrying the same event for up to 3 days.
  try {
    const vs = vsStore();
    const cal = sanitizeCal(await vs.get("calendar", { type: "json" }));
    const calSecret = await vs.get("cal-secret");
    if (cal.scriptUrl && calSecret) {
      const row = (k, v) => v ? `<tr><td style="padding:4px 12px 4px 0;color:#5f7891">${k}</td><td style="padding:4px 0"><b>${h(v)}</b></td></tr>` : "";
      const html = `<div style="font-family:Arial,sans-serif;color:#17324c;max-width:560px">
        <h2 style="margin:0 0 8px">💰 Payment received -- ${h(currency)} $${amount.toFixed(2)}</h2>
        <table style="border-collapse:collapse;font-size:15px">
          ${row("Item", desc)}
          ${row("Payer email", email)}
          ${row("Payment link ID", paymentLinkId)}
          ${row("Event", event.type)}
        </table></div>`;
      await callScript(cal, calSecret, { action: "mail", to: TANIA_EMAIL, subject: `Payment received: ${currency} $${amount.toFixed(2)}${desc ? " -- " + desc : ""}`, html, fromName: "The WebSwan" });
    }
  } catch (e) { /* swallow -- Stripe only needs the 200 below */ }

  // Dec 10 2026 (Tania: "add the payment hook so Sentinel can have that too"): the same payment also lights Dispatch's green
  // dot in WorkPilot. Best-effort and separate, so a chat-store hiccup can never stop the 200 Stripe needs.
  try {
    const ts = getStore({ name: "team", consistency: "strong" });
    const r = addPaymentNote((await ts.get("chat-dispatch", { type: "json" })) || [], { amount, currency, desc, email }, Date.now(), Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5));
    if (r.added) await ts.setJSON("chat-dispatch", r.chat);
  } catch (e) { /* best-effort */ }

  // Dec 5 2026 (Tania: "he needs to be able to get a notification when it is a paying client"):
  // match the payer's email against WorkPilot leads and flag it in Sebastien's own field, so he
  // knows to STOP treating this lead as a free compliance-audit prospect -- a paying client's
  // full test runs through the Website Test Lab/appraisal path instead, never the free tool.
  // Best-effort and separate from the email try/catch above: a lookup miss or Firestore hiccup
  // here must never stop the 200 OK Stripe needs, and a lead that doesn't exist yet (first-time
  // buyer with no WorkPilot record) is a normal, expected outcome, not an error.
  if (email) {
    try {
      const leadId = await findLeadIdByEmail(email);
      if (leadId) {
        await appendDedicatedField(
          "leads/" + leadId,
          "sebastienProspectIntelligence",
          `PAYING CLIENT as of today (Stripe: ${currency} $${amount.toFixed(2)}${desc ? " -- " + desc : ""}). Stop any free compliance-lead workflow for this lead -- a paying client's full test goes through the Website Test Lab (appraisal), never the free Cookie/ADA Tester.`,
          "Stripe"
        );
      }
    } catch (e) { /* best-effort -- the payment notification above already succeeded and is the real result */ }
  }

  // Dec 27 2026 (Tania: "no submission until they pay... BLOCK THEM"): if this is a Mache Aytien
  // Global application's payment, finalize it here too -- the reliable path, independent of whether
  // the applicant's own browser ever makes it back to the success page (see lib/mache-finalize.mjs;
  // idempotent, so it's harmless if action:"confirm" already finalized the same Checkout Session).
  if (event.type === "checkout.session.completed" && obj.metadata && obj.metadata.kind === "mache_application") {
    try {
      const result = await finalizeMacheApplication(obj.id, { amount });
      if (result.ok && result.justFinalized) await logActivity("mache_application", result.rec.id);
    } catch (e) { /* best-effort -- Stripe only needs the 200 below; action:"confirm" is the other path in */ }
  }

  return new Response("ok", { status: 200 });
};
