// Rosie DIY order (Tania + Clara, Dec 18 2026): pay as you go, charged for exactly what the visitor picked, in ONE Stripe payment.
// Prices live ONLY here on the server -- the browser only ever says which items and how many, never an amount.
export const ROSIE_ITEMS = {
  image:       { label: "Branded image, graphic or ad design", price: 75, pieces: 1 },
  videoScript: { label: "Video script with storyboard", price: 95, pieces: 1 },
  blog:        { label: "Blog post", price: 65, pieces: 1 },
  slides:      { label: "Slide outline", price: 35, pieces: 1 },
  ownVideo:    { label: "Your own video built into a branded piece", price: 85, pieces: 1 },
  pack:        { label: "DIY Content Pack (3 images, 1 video script, 1 blog post)", price: 225, pieces: 5 },
};
export const MAX_QTY = 10;
const qtyOf = (v) => Math.max(0, Math.min(MAX_QTY, Number.isFinite(+v) ? Math.floor(+v) : 0));

// Whatever the browser sends becomes a clean { key: qty } with only known items and sane quantities.
export function cleanOrder(raw) {
  const out = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) for (const k of Object.keys(ROSIE_ITEMS)) { const q = qtyOf(raw[k]); if (q) out[k] = q; }
  return out;
}
export function priceOrder(order) {
  const lines = [];
  for (const k of Object.keys(ROSIE_ITEMS)) {
    const qty = (order || {})[k] || 0; if (!qty) continue;
    const it = ROSIE_ITEMS[k];
    lines.push({ key: k, label: it.label, qty, unit: it.price, amount: it.price * qty, pieces: it.pieces * qty });
  }
  return { lines, total: lines.reduce((a, l) => a + l.amount, 0), pieces: lines.reduce((a, l) => a + l.pieces, 0) };
}
// What is still unpaid: the order minus what earlier payments already covered.
export function owedOrder(order, paidLines) {
  const out = {};
  for (const k of Object.keys(order || {})) { const d = (order[k] || 0) - ((paidLines || {})[k] || 0); if (d > 0) out[k] = d; }
  return out;
}
export const orderSummary = (priced) => priced.lines.map((l) => l.qty + " x " + l.label).join(", ");
