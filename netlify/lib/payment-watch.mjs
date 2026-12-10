// Tania, Dec 10 2026: "yes add the payment hook so Sentinell can have that too." When Stripe says a payment cleared, drop a
// short note into Dispatch's chat (the chat WorkPilot polls to light his green dot), next to the Sentinell visitor notes.
// The email Tania already gets stays; this only adds the dot. Pure: storage is passed in, so it is testable without Netlify.
export const PAYMENT_KIND = "payment-watch";
const DEDUPE_MS = 5 * 60e3; // Stripe fires several events for one payment (checkout + payment_intent): one note, not three
const timeLabel = (ms) => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }) + " PT";
const clip = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

export function paymentText(p, now) {
  const amt = "$" + Number(p.amount || 0).toFixed(2) + " " + (p.currency || "USD");
  const item = clip(p.desc, 80), who = clip(p.email, 100);
  return "💰 Payment received: " + amt + (item ? " for " + item : "") + (who ? " from " + who : "") + " (" + timeLabel(now) + ").";
}

// Returns { chat, added }. A repeat of the same amount + payer inside 5 minutes is skipped.
export function addPaymentNote(chat, p, now, newId) {
  const h = Array.isArray(chat) ? chat.slice() : [];
  const amount = Number(p.amount || 0), email = clip(p.email, 100).toLowerCase();
  const dup = h.slice(-30).some((m) => m && m.kind === PAYMENT_KIND && m.amount === amount && (m.email || "") === email && now - Date.parse(m.at || 0) < DEDUPE_MS);
  if (dup) return { chat: h, added: false };
  h.push({ id: newId, at: new Date(now).toISOString(), role: "assistant", kind: PAYMENT_KIND, from: "stripe", amount, email, text: paymentText(p, now) });
  return { chat: h.slice(-500), added: true };
}
