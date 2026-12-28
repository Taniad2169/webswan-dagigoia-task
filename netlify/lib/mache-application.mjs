// Mache Aytien Global business application (Tania, Dec 18 2026). The public page (its own GitHub Pages repo) posts here.
// Pure helpers: validation, the Dispatch note and the email, so every rule is testable without Netlify.
export const ENTITIES = ["LLC", "Corp", "Solopreneur"];
export const ADS = ["Word of mouth", "Website", "Social media", "Referral", "Other"];
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const yn = (v) => (v === "Yes" || v === "No" ? v : "");

// Returns { error } or { rec }. Never trusts the page: lengths and choices are re-checked here.
export function cleanApplication(b, now, newId) {
  if (!b || typeof b !== "object") return { error: "Bad request." };
  if (clean(b.hp, 20)) return { honeypot: true };
  const rec = {
    id: newId, at: now,
    businessName: clean(b.businessName, 120), ownerName: clean(b.ownerName, 100), address: clean(b.address, 200),
    phone: clean(b.phone, 25), email: clean(b.email, 120).toLowerCase(), years: clean(b.years, 40),
    license: yn(b.license), entity: (Array.isArray(b.entity) ? b.entity : []).filter((e) => ENTITIES.includes(e)).filter((e, i, a) => a.indexOf(e) === i),
    review: yn(b.review), reviewUrl: "", ads: ADS.includes(b.ads) ? b.ads : "", adsOther: "", locs: yn(b.locs), locAddr: "", status: "applied"
  };
  if (rec.businessName.length < 2) return { error: "Please enter the name of your business." };
  if (rec.ownerName.length < 2) return { error: "Please enter the owner's name." };
  if (rec.address.length < 5) return { error: "Please enter your business address." };
  const digits = rec.phone.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return { error: "Please enter a valid phone number." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rec.email)) return { error: "Please enter a valid email address." };
  if (!rec.years) return { error: "Please tell us how long you have been in business." };
  if (!rec.license) return { error: "Please tell us if you have a license." };
  if (!rec.entity.length) return { error: "Please choose at least one type of entity." };
  if (!rec.review) return { error: "Please tell us if you have Google reviews." };
  if (rec.review === "Yes") { rec.reviewUrl = clean(b.reviewUrl, 300); if (!/^https?:\/\/\S+\.\S+/.test(rec.reviewUrl)) return { error: "Please paste the link to your Google reviews." }; }
  if (!rec.ads) return { error: "Please choose how you advertise." };
  if (rec.ads === "Other") { rec.adsOther = clean(b.adsOther, 50); if (rec.adsOther.length < 2) return { error: "Please tell us what other advertising you use." }; }
  if (!rec.locs) return { error: "Please tell us if you have other locations." };
  if (rec.locs === "Yes") { rec.locAddr = clean(b.locAddr, 100); if (rec.locAddr.length < 5) return { error: "Please enter the address of your other location." }; }
  if (b.consent !== true) return { error: "Please tick the box so we may contact you." };
  return { rec };
}

const stamp = (ms) => new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT";

// Plain text for Dispatch's chat (his green dot). Contact details are included on purpose: this is
// a lead Tania must call back -- and, as of Dec 27 2026, this only ever fires after Stripe has
// confirmed the $125 cleared (see ../mache-finalize.mjs), never on a raw unpaid submission.
export function applicationNote(rec) {
  return "✅ PAID -- Mache Aytien Global application (" + stamp(rec.at) + ")\n" +
    rec.businessName + " — owner " + rec.ownerName + "\n" +
    "Phone " + rec.phone + " · " + rec.email + "\n" +
    "Address: " + rec.address + "\n" +
    "In business: " + rec.years + " · License: " + rec.license + " · Entity: " + rec.entity.join(", ") + "\n" +
    "Google reviews: " + (rec.review === "Yes" ? rec.reviewUrl : "No") + "\n" +
    "Advertises by: " + (rec.ads === "Other" ? "Other (" + rec.adsOther + ")" : rec.ads) + "\n" +
    "Other locations: " + (rec.locs === "Yes" ? rec.locAddr : "No") + "\n" +
    "The $125 onboarding payment has cleared in Stripe -- go build their profile on Mache Ayisien Global now.";
}

const esc = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export function applicationEmail(rec) {
  const row = (k, v) => v ? `<tr><td style="padding:4px 12px 4px 0;color:#5f7891;vertical-align:top">${k}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>` : "";
  return `<div style="font-family:Arial,sans-serif;color:#17324c;max-width:600px"><h2 style="margin:0 0 8px">✅ Paid -- Mache Aytien Global application</h2>
  <table style="border-collapse:collapse;font-size:15px">${row("Business", rec.businessName)}${row("Owner", rec.ownerName)}${row("Address", rec.address)}${row("Phone", rec.phone)}${row("Email", rec.email)}${row("In business", rec.years)}${row("License", rec.license)}${row("Entity", rec.entity.join(", "))}${row("Google reviews", rec.review === "Yes" ? rec.reviewUrl : "No")}${row("Advertises by", rec.ads === "Other" ? "Other: " + rec.adsOther : rec.ads)}${row("Other locations", rec.locs === "Yes" ? rec.locAddr : "No")}</table>
  <p style="font-size:13px;color:#5f7891">They saw the page's disclaimer (The WebSwan is the certified developer that created the platform, not its owner) and agreed to be contacted. Their $125 onboarding payment has cleared in Stripe -- go complete their listing on Mache Ayisien Global.</p></div>`;
}
