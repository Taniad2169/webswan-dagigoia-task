// Finalizes a Mache Aytien Global application once Stripe confirms the $125 onboarding payment
// cleared (Tania, Dec 27 2026: "no submission until they pay... BLOCK THEM"). Two independent
// callers can reach this, and it is safe to call more than once for the same Stripe Checkout
// Session -- whichever gets there first wins, the other sees { ok:true, justFinalized:false } and
// does nothing more:
//   1. netlify/functions/mache-application.mjs, action:"confirm" -- the applicant's own browser,
//      the moment Stripe redirects them back to the page after a successful payment.
//   2. netlify/functions/stripe-payment-notify.mjs -- the Stripe webhook, which still fires even
//      if the applicant closes the tab before the redirect completes. This is the reliable path.
// Moves the application from the "mache-pending" blob (written right before sending them to Stripe
// Checkout) into the real "requests" list, emails Tania, and drops a note into Dispatch's chat with
// the payer's name and business name so she can go complete their listing on Mache Ayisien Global.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { applicationNote, applicationEmail } from "./mache-application.mjs";
import { store as vsStore } from "./central.mjs";
import { sanitizeCal, callScript } from "./cal.mjs";
import { WATCH_KIND } from "./sentinell-watch.mjs";

const TO = "thewebswann@gmail.com";

async function emailTania(rec) {
  try {
    const vs = vsStore();
    const cal = sanitizeCal(await vs.get("calendar", { type: "json" })), secret = await vs.get("cal-secret");
    if (!cal.scriptUrl || !secret) return false;
    const r = await callScript(cal, secret, { action: "mail", to: TO, subject: "PAID -- Mache Aytien Global application: " + rec.businessName, html: applicationEmail(rec), fromName: "Mache Aytien Global" });
    return !!(r && r.ok);
  } catch (e) { return false; }
}

export async function finalizeMacheApplication(sessionId, paymentInfo) {
  if (!sessionId) return { ok: false, reason: "Missing payment session." };
  const s = getStore({ name: "mache-applications", consistency: "strong" });
  const pending = getStore({ name: "mache-pending", consistency: "strong" });

  const list = (await s.get("requests", { type: "json" })) || [];
  if (list.some((x) => x.stripeSessionId === sessionId)) return { ok: true, justFinalized: false };

  const rec = await pending.get(sessionId, { type: "json" });
  if (!rec) return { ok: false, reason: "No application found for this payment." };

  rec.status = "paid";
  rec.paidAt = Date.now();
  rec.stripeSessionId = sessionId;
  if (paymentInfo && paymentInfo.amount) rec.amountPaid = paymentInfo.amount;

  list.unshift(rec);
  await s.setJSON("requests", list.slice(0, 2000));
  try { await pending.delete(sessionId); } catch (e) { /* best-effort cleanup -- the application is already saved above */ }

  const emailed = await emailTania(rec);
  try {
    const ts = getStore({ name: "team", consistency: "strong" });
    const chat = (await ts.get("chat-dispatch", { type: "json" })) || [];
    chat.push({ id: Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5), at: new Date().toISOString(), role: "assistant", kind: WATCH_KIND, from: "mache", ev: "paid", sid: rec.id, text: applicationNote(rec) });
    await ts.setJSON("chat-dispatch", chat.slice(-500));
  } catch (e) { /* a missed note must never fail finalizing, which is already saved and emailed */ }

  return { ok: true, justFinalized: true, rec, emailed };
}
