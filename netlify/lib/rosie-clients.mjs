// Rosie paying clients (Tania + Clara, Dec 18 2026): $349/month = up to 8 images a month, then the client buys
// extra credits ($25 each, or 5 for $99, never expire). Until now only the free trial was enforced; a paying client
// had no record, so nothing could stop them going over. A client record is created by Tania (signed in), gets a
// private code, and Rosie counts every finished piece against it: the 8 monthly images first, then credits, then STOP.
import crypto from "node:crypto";

export const CLIENT_MONTHLY_IMAGES = 8;
export const PERIOD_MS = 30 * 86400000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I so a code read over the phone is not misheard
export const CODE_RE = /^RZ-[A-HJ-NP-Z2-9]{6}$/;

export function newClientCode() {
  const bytes = crypto.randomBytes(6);
  let s = "";
  for (let i = 0; i < 6; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return "RZ-" + s;
}
export function cleanCode(v) { const c = String(v || "").trim().toUpperCase(); return CODE_RE.test(c) ? c : ""; }

// Start a new 30-day period when the old one is over. Credits are a separate pool and are never touched here.
export function rollPeriod(rec, now = Date.now()) {
  if (!rec.periodStart || now - rec.periodStart >= PERIOD_MS) { rec.periodStart = now; rec.used = 0; }
  return rec;
}
export function imagesLeft(rec, now = Date.now()) {
  rollPeriod(rec, now);
  return Math.max(0, CLIENT_MONTHLY_IMAGES - (rec.used || 0)) + Math.max(0, rec.credits || 0);
}
// A finished image is counted against the monthly 8 first, then against a credit.
export function countPiece(rec, now = Date.now()) {
  rollPeriod(rec, now);
  if ((rec.used || 0) < CLIENT_MONTHLY_IMAGES) rec.used = (rec.used || 0) + 1;
  else if ((rec.credits || 0) > 0) rec.credits -= 1;
  rec.pieces = (rec.pieces || 0) + 1;
  return rec;
}
export function renewDate(rec) { return new Date((rec.periodStart || Date.now()) + PERIOD_MS); }

export function limitBlockText(rec, lang) {
  const d = renewDate(rec);
  const en = "You've used all " + CLIENT_MONTHLY_IMAGES + " images in your plan for this month" + ((rec.credits || 0) === 0 ? " and you have no extra credits left" : "") + ". Extra images are $25 each, or 5 for $99, and they never expire. Tania will send you a secure payment link -- leave your name and phone or email below, or reply to her email. Your " + CLIENT_MONTHLY_IMAGES + " monthly images renew on " + d.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/Los_Angeles" }) + ".";
  const es = "Ya usaste las " + CLIENT_MONTHLY_IMAGES + " imagenes de tu plan de este mes" + ((rec.credits || 0) === 0 ? " y no te quedan creditos extra" : "") + ". Las imagenes extra cuestan $25 cada una, o 5 por $99, y nunca vencen. Tania te enviara un enlace de pago seguro -- deja tu nombre y telefono o correo abajo, o responde a su correo. Tus " + CLIENT_MONTHLY_IMAGES + " imagenes mensuales se renuevan el " + d.toLocaleDateString("es-US", { month: "long", day: "numeric", timeZone: "America/Los_Angeles" }) + ".";
  return lang === "es" ? es : en; // other languages fall back to English until Tania approves translations of a price message
}
export const pausedText = "This Rosie plan is paused right now. Please contact Tania at (415) 877-0687 and she will get you going again.";
