// Tania, Dec 28: "add this stripe account to sentinel voice to monitor for us as well" -- Sentinel's
// nightly-style check, but for The WebSwan's main Stripe account (acct_1UP884QpxOXnAkFb -- the one behind
// Julia DKN, WebSwan Media Network, Mache Ayisien Global, the one-time payment/setup-fee links, Sentinel DIY,
// tester-setup-fee, etc.). READ-ONLY: uses a brand-new restricted key (STRIPE_SECRET_KEY_SENTINEL) that can
// only Read Balance, Charges and Refunds (which also covers Radar early fraud warnings), and Payment Disputes --
// it cannot write anything, cannot see card numbers, and is separate from the STRIPE_SECRET_KEY the billing
// functions use to create Checkout Sessions/Payment Links/Prices/Products. Reports once a day to Sentinel's own
// chat, same pattern as sentinel-dialer-check.mjs.
import { getStore } from "@netlify/blobs";
import { addMessages } from "../lib/team.mjs";
import { ptHour } from "../lib/team-jobs.mjs";

const KEY = process.env.STRIPE_SECRET_KEY_SENTINEL;

async function stripeGet(path) {
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    headers: { Authorization: "Bearer " + KEY },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j && j.error && j.error.message) || ("Stripe " + path + " -> HTTP " + r.status));
  return j;
}

const money = (cents, currency) => (Number(cents || 0) / 100).toLocaleString("en-US", { style: "currency", currency: String(currency || "usd").toUpperCase() });

export default async () => {
  if (ptHour() !== 8) return new Response("not 8am Pacific");
  const store = getStore({ name: "sentinel-checks", consistency: "strong" });
  const todayPT = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const guardKey = "sentinel-stripe-check-" + todayPT;
  if (await store.get(guardKey)) return new Response("already ran today");
  await store.set(guardKey, "1");

  const issues = [], ok = [];

  if (!KEY) {
    try { await addMessages("sentinel", [{ role: "agent", kind: "error", text: "## 💳 Stripe check\n🔴 STRIPE_SECRET_KEY_SENTINEL isn't set -- I can't monitor the Stripe account at all right now." }]); } catch (e) {}
    return new Response("no key configured");
  }

  // 1. Balance -- flag a negative available balance (money owed back to Stripe).
  try {
    const bal = await stripeGet("balance");
    const negatives = (bal.available || []).filter((b) => b.amount < 0);
    if (negatives.length) issues.push("Available Stripe balance is NEGATIVE: " + negatives.map((b) => money(b.amount, b.currency)).join(", ") + " -- Stripe may debit the bank account on file to cover this.");
    else {
      const totals = (bal.available || []).map((b) => money(b.amount, b.currency)).join(", ") || "$0.00";
      ok.push("Available balance: " + totals + ".");
    }
  } catch (e) { issues.push("Couldn't read the account balance (" + e.message + ")."); }

  // 2. Disputes needing a response -- these have a hard deadline (evidence_details.due_by).
  try {
    const disp = await stripeGet("disputes?limit=20");
    const needsResponse = (disp.data || []).filter((d) => d.status === "needs_response" || d.status === "warning_needs_response");
    if (needsResponse.length) {
      const lines = needsResponse.map((d) => {
        const due = d.evidence_details && d.evidence_details.due_by ? new Date(d.evidence_details.due_by * 1000).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric" }) : "no deadline shown";
        return money(d.amount, d.currency) + " dispute (" + d.reason + "), due " + due;
      });
      issues.push(needsResponse.length + " dispute(s) need a response: " + lines.join("; ") + ".");
    } else ok.push("No disputes currently need a response.");
  } catch (e) { issues.push("Couldn't read disputes (" + e.message + ")."); }

  // 3. Failed charges in the last 24h -- a cluster can mean a broken Checkout flow or a card-testing/fraud attempt.
  try {
    const since = Math.floor(Date.now() / 1000) - 24 * 3600;
    const ch = await stripeGet("charges?limit=50&created[gte]=" + since);
    const all = ch.data || [];
    const failed = all.filter((c) => c.status === "failed");
    if (failed.length >= 5) issues.push(failed.length + " failed charges in the last 24h (out of " + all.length + " attempts) -- worth a look in case it's card testing or a broken checkout.");
    else if (failed.length) ok.push(failed.length + " failed charge(s) in the last 24h (normal range).");
    else ok.push("No failed charges in the last 24h.");
  } catch (e) { issues.push("Couldn't read recent charges (" + e.message + ")."); }

  // 4. Radar early fraud warnings -- these are actionable (often need a refund before a dispute lands).
  try {
    const efw = await stripeGet("radar/early_fraud_warnings?limit=10");
    const open = (efw.data || []).filter((w) => w.actionable);
    if (open.length) issues.push(open.length + " open Radar fraud warning(s) -- Stripe flagged these charges as likely fraud; refunding before a dispute arrives usually avoids the dispute fee.");
    else ok.push("No open Radar fraud warnings.");
  } catch (e) { /* Radar isn't available on every account -- don't treat this as an issue. */ }

  const headline = issues.length ? ("🔴 " + issues.length + " thing" + (issues.length > 1 ? "s" : "") + " on The WebSwan's Stripe account need attention:") : "🟢 The WebSwan's Stripe account looks healthy.";
  const body = [headline, issues.length ? issues.map((x) => "- " + x).join("\n") : "", "", "Checked just now:", ok.map((x) => "- " + x).join("\n")].filter(Boolean).join("\n");
  try { await addMessages("sentinel", [{ role: "agent", kind: issues.length ? "error" : "success", text: "## 💳 Stripe check (The WebSwan, acct_1UP884QpxOXnAkFb)\n" + body }]); } catch (e) {}
  return new Response(issues.length ? "issues: " + issues.length : "healthy");
};
export const config = { schedule: "10 15,16 * * *" };
