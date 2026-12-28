// Jennifer Moreau (WSMN Central): email-only handoff of patient/client contact requests from Rachel (or any
// inbound-facing agent) to the practice's own office. Tania, Dec 27 2026, her exact words: "jennifer send ONLY
// an email to their office ... that is the job of their office to follow up no more jennifer calling their
// office" -- the old Mode 1 booking call (placeCentralCall, formerly under the name "Jennifer Reid") is retired
// for good, not just unused: there is no more tiering (call vs email by plan) anywhere in this flow, every
// prospect who says yes gets exactly one email to the office, every time.
import { getStore } from "@netlify/blobs";
import { sanitizeCal, callScript } from "./cal.mjs";
import { addMessages } from "./team.mjs";

export const store = () => getStore({ name: "voice-studio", consistency: "strong" });
export function e164(p) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.length === 10) d = "1" + d;
  return /^1[2-9]\d{2}[2-9]\d{6}$/.test(d) ? "+" + d : "";
}

const h = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const EMAIL_SUBJECT = "WSMN client/patient requesting to be contacted or need appointment";

// Email the practice's own office about a request, with the WSMN file number (provider code). Sent from Tania's
// Google account, as Jennifer Moreau. Subject is always exactly EMAIL_SUBJECT -- never a different line for a
// different plan, since every provider now gets the same flat $69/month and the same email-only handling.
export async function emailPractice(s, rec, to) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to || ""))) return { ok: false, why: "no practice email on the WSMN profile" };
  const cal = sanitizeCal(await s.get("calendar", { type: "json" })), secret = await s.get("cal-secret");
  if (!cal.scriptUrl || !secret) return { ok: false, why: "email bridge not connected" };
  const row = (k, v) => v ? `<tr><td style="padding:4px 12px 4px 0;color:#5f7891">${k}</td><td style="padding:4px 0"><b>${h(v)}</b></td></tr>` : "";
  const html = `<div style="font-family:Arial,sans-serif;color:#17324c;max-width:560px">
  <h2 style="color:#082a48;margin:0 0 6px">✉️ New request for your office</h2>
  <p>Hello ${h(rec.providerPractice || rec.providerName)}'s office,</p>
  <p>Someone chose ${h(rec.providerName)}${rec.providerPractice ? " at " + h(rec.providerPractice) : ""} on WebSwan Media Network and asked your office to contact them.</p>
  <table style="border-collapse:collapse;font-size:15px">${row("File number", rec.providerCode)}${row("Doctor/attorney", rec.providerName)}${row("Practice", rec.providerPractice)}${row("Name", rec.name)}${row("Phone", rec.phone)}${row("Email", rec.email)}${row("Best time to reach", rec.bestTime)}${rec.payment ? row("Paying", rec.payment) : ""}${row("Location", [rec.city, rec.state].filter(Boolean).join(", "))}${row("Received", new Date(rec.at).toLocaleString("en-US", { timeZone: "America/Los_Angeles" }) + " PT")}</table>
  <p style="font-size:13px;color:#5f7891">They agreed to be contacted. No medical or legal details were collected. This is the only message we'll send about this request -- please reply to this email with any questions and include your file number. It is your office's job to follow up with the client/patient directly; we do not call on your behalf.</p>
  <p style="font-size:13px;color:#5f7891">Jennifer Moreau · WebSwan Media Network · powered by The WebSwan</p></div>`;
  try { const r = await callScript(cal, secret, { action: "mail", to, subject: EMAIL_SUBJECT, html, fromName: "Jennifer Moreau · WebSwan Media Network" }); return r && r.ok ? { ok: true } : { ok: false, why: (r && r.error) || "mail failed" }; }
  catch (e) { return { ok: false, why: "mail: " + String(e.message || e).slice(0, 120) }; }
}

// Tania, Dec 27 2026, her exact words: "i need a notification in jennifer's profile sent to sentinel when a
// patient/client request to be contacted by the practice's office with name of practice and name of the
// doctor/attorney and state location in case they call or email me in regards to not getting my AI leads sent
// to them i can go verify". Fires every time a request is emailed to a practice, from Jennifer Moreau's own
// profile, into Sentinel's WorkPilot chat -- the same addMessages handoff pattern every other agent-to-agent
// notification already uses (see notifyMariskaOfHiccup in sentinell-watch.mjs). A missed notification must
// never break the email send itself, so a failure here is swallowed.
export async function notifySentinelOfLead(rec) {
  try {
    const t = new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit", month: "short", day: "numeric" }) + " PT";
    const text = [
      "📨 Jennifer Moreau sent a WSMN lead email (" + t + ").",
      "Practice: " + (rec.providerPractice || "not given"),
      "Doctor/attorney: " + (rec.providerName || "not given"),
      "State/location: " + ([rec.city, rec.state].filter(Boolean).join(", ") || "not given"),
      "File number: " + (rec.providerCode || "not given"),
      "Kept so Tania can verify a lead was really sent, if the practice ever says they didn't get it."
    ].join("\n");
    await addMessages("sentinel", [{ role: "user", kind: "jennifer-moreau-lead", from: "jennifer-moreau", text }]);
  } catch (e) { /* a missed notification must never break the lead email */ }
}
