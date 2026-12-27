// Tania, Dec 26 2026: "that is the way i want ours" -- the WebSwan email layout, modeled on the clean card style she liked:
// a small brand badge, her message (still fully editable text), a COMPLIANCE NEWS box with the state's lawsuit and penalty
// facts and a button to the ADA/cookie tester, one tile per product (Sentinel DIY, Grace, Rosie, SwanDesk AI 7-day trial),
// a "book 10 minutes" button and a plain footer with an opt-out line. Used for Eva's lead drafts, Sebastien's outreach
// (the lavender flow) and Tatiana's campaign emails. Email-safe: tables and inline styles only, no scripts, buttons are links.
// The same layout lives in WorkPilot (evaBrandedHtml in Daily-task/index.html) for drafts saved from a lead's Eva window.
import { stateComplianceFacts, STATE_OPTIONS } from "./state-compliance-facts.mjs";

export const EMAIL_LINKS = {
  diy: "https://www.thewebswan.com/diy",                       // Sentinel DIY + Rosie, one button (Tania, Dec 26 2026)
  grace: "https://taniad2169.github.io/webswan-dagigoia-task/diy-starter/grace.html",
  directory: "https://ads.webswanmedianetwork.com",            // doctors and lawyers only
  swandesk: "https://swandesk-ai.netlify.app/demo/",
  checker: "https://taniad2169.github.io/Daily-task/cookie-ada-test.html",
  lawsuits: "https://www.accessibilitychecker.org/blog/ada-website-lawsuits-by-state/",
  book: "https://calendar.app.google/V5vTgj1L22g4YvTq5"
};
const PROMO = { compliance: "Website compliance", advertising: "WebSwan Media Network", swandesk: "SwanDesk AI", sentinel: "Sentinel DIY", grace: "Grace, funding guide", rosie: "Rosie, content creator", trial: "7-day free trial" };
const GENERIC_NEWS = "In 2025 alone, 8,667 ADA Title III website and accessibility lawsuits were filed in federal court, and about twenty states now have their own privacy laws, many with Attorney General penalties of up to $7,500 per violation.";
const esc = (t) => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Pure: which promotion an email is about, from its own words (default: compliance).
export function emailKind(text) {
  const t = String(text || "").toLowerCase();
  if (/nonprofit|non-profit|donation|501\(c\)|grace/.test(t)) return "grace";
  if (/7-day|seven-day|free trial|free week/.test(t)) return "trial";
  if (/sentinel|landing page/.test(t)) return "sentinel";
  if (/rosie|social media post|content creator/.test(t)) return "rosie";
  if (/swandesk|ai receptionist|receptionist/.test(t)) return "swandesk";
  if (/media network|advertis|new patients|new clients/.test(t)) return "advertising";
  return "compliance";
}

// Pure: a 2-letter state from a lead hand-off ("state: TX", "State: Texas", or an address ending ", TX 78701"), or "".
export function stateFromText(text) {
  const t = String(text || "");
  const m = t.match(/\bstate\s*[:=]\s*([A-Za-z .]{2,20})/i) || t.match(/,\s*([A-Z]{2})\s+\d{5}\b/);
  if (!m) return "";
  const v = m[1].trim();
  if (/^[A-Za-z]{2}$/.test(v) && stateComplianceFacts(v)) return v.toUpperCase();
  const hit = STATE_OPTIONS.find((o) => o.name.toLowerCase() === v.toLowerCase().replace(/\.$/, ""));
  return hit ? hit.code : "";
}

// Pure: the compliance-news line for a state (its lawsuit picture, then its penalties), or the national facts.
export function stateNews(code) {
  const f = code ? stateComplianceFacts(code) : null;
  if (!f) return GENERIC_NEWS;
  return [f.lawsuitNote, f.penaltyNote].filter(Boolean).join(" ") || GENERIC_NEWS;
}

export function brandedEmailHtml(bodyHtml, { kind = "compliance", state = "" } = {}) {
  const brand = kind === "advertising" ? "WebSwan Media Network" : ["sentinel", "rosie"].includes(kind) ? "The WebSwan" : "WebSwan Digital Solutions";
  const st = String(state || "").trim().toUpperCase().slice(0, 2);
  const f = st ? stateComplianceFacts(st) : null;
  const btn = (href, label, bg) => '<a href="' + href + '" style="display:inline-block;background:' + bg + ';color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:999px;">' + label + "</a>";
  const tile = (href, icon, title, sub, hot) => '<td width="50%" valign="top" style="padding:6px;"><a href="' + href + '" style="display:block;text-decoration:none;border-radius:16px;padding:14px;background:' + (hot ? "#06b6d4" : "#ecf9fd") + ";border:1px solid " + (hot ? "#06b6d4" : "#cdeef8") + ';"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td valign="middle" style="width:44px;height:44px;background:#ffffff;border-radius:12px;text-align:center;font-size:22px;">' + icon + '</td><td valign="middle" style="padding-left:12px;"><div style="font-size:16px;font-weight:800;color:' + (hot ? "#ffffff" : "#0b2540") + ';">' + title + '</div><div style="font-size:12.5px;color:' + (hot ? "#ecfeff" : "#5b7083") + ';margin-top:2px;line-height:1.4;">' + sub + "</div></td></tr></table></a></td>";
  return '<div style="margin:0;padding:24px 10px;background:#eef4fa;font-family:Arial,Helvetica,sans-serif;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d6e4f0;">'
    + '<tr><td style="background:#0b3a5b;padding:16px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td width="96" valign="middle"><img src="https://taniad2169.github.io/webswan-dagigoia-task/email-assets/ws-logo.png" width="88" alt="The WebSwan" style="display:block;width:88px;height:auto;background:#ffffff;border-radius:12px;padding:6px;"></td><td valign="middle" align="center" style="padding:0 10px;"><span style="display:inline-block;background:#ffffff;color:#0b3a5b;font-size:12px;font-weight:700;padding:5px 12px;border-radius:999px;">&#9679; ' + esc(brand) + '</span><div style="color:#93e5fa;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;margin-top:10px;">&#10035; ' + esc(PROMO[kind] || "The WebSwan") + '</div></td><td width="84" valign="middle" align="right"><img src="https://taniad2169.github.io/webswan-dagigoia-task/email-assets/tania.jpg" width="72" height="72" alt="Tania Domingue, founder" style="display:block;width:72px;height:72px;border-radius:50%;border:3px solid #ffffff;"></td></tr></table></td></tr>'
    + '<tr><td style="padding:22px 24px 6px;font-size:15px;line-height:1.6;color:#1f2937;">' + bodyHtml + "</td></tr>"
    + '<tr><td style="padding:12px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff6e8;border-left:4px solid #f59e0b;border-radius:10px;"><tr><td style="padding:14px 16px;"><div style="font-size:13px;font-weight:700;color:#92400e;text-transform:uppercase;letter-spacing:.05em;">&#9878;&#65039; Compliance news' + (f ? " &middot; " + esc(f.label) : "") + '</div><div style="font-size:14px;color:#3b2a10;line-height:1.55;margin:6px 0 12px;">' + esc(stateNews(st)) + "</div>" + btn(EMAIL_LINKS.checker, "Is your website compliant in your state? Check it here &rarr;", "#b45309") + '<div style="font-size:12.5px;margin-top:10px;"><a href="' + EMAIL_LINKS.lawsuits + '" style="color:#92400e;font-weight:700;">See the states with the most website lawsuits &rarr;</a></div>' + "</td></tr></table></td></tr>"
    + '<tr><td style="padding:14px 18px 4px;"><div style="font-size:13px;font-weight:800;color:#0891b2;text-transform:uppercase;letter-spacing:.12em;padding:0 6px 8px;">Tools we built for you</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">'
    + "<tr>" + tile(EMAIL_LINKS.diy, "&#127912;", "Sentinel DIY + Rosie", "Design your landing page with Sentinel (2 hours), and let Rosie make your social posts and content.") + tile(EMAIL_LINKS.grace, "&#128155;", "Grace", "Nonprofit? Is your website compliant and ready to accept donations?") + "</tr>"
    + "<tr>" + tile(EMAIL_LINKS.directory, "&#129658;", "Doctors &amp; lawyers only", "Get listed in our verified directory. Visit ads.webswanmedianetwork.com.") + tile(EMAIL_LINKS.swandesk, "&#129302;", "SwanDesk AI", "7-day free trial: Jennifer, Eva and Jonathan. Book your free demo.", true) + "</tr>"
    + "</table></td></tr>"
    + '<tr><td style="padding:16px 24px 22px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#c9f0fb;border-radius:22px;"><tr><td align="center" style="padding:28px 18px;"><div style="font-size:24px;font-weight:800;color:#0b2540;line-height:1.25;">Want a quick 10-minute<br>call with Tania?</div><div style="height:16px;line-height:16px;">&nbsp;</div><a href="' + EMAIL_LINKS.book + '" style="display:inline-block;background:#0b1b2b;color:#ffffff;text-decoration:none;font-weight:800;font-size:16px;padding:12px 14px 12px 26px;border-radius:999px;">Schedule a call &nbsp;<span style="display:inline-block;background:#22d3ee;color:#0b1b2b;border-radius:999px;width:32px;height:32px;line-height:32px;text-align:center;">&rarr;</span></a><div style="font-size:14px;color:#4a6378;margin-top:14px;">or simply reply to this email &middot; or call Sebastien at <a href="tel:+12295446718" style="color:#0b5d8f;text-decoration:none;font-weight:700;">(229) 544-6718</a></div></td></tr></table></td></tr>'
    + '<tr><td style="background:#f6f9fc;padding:14px 24px;font-size:12px;color:#6b7c8f;line-height:1.5;">Tania Domingue &middot; The WebSwan &middot; WebSwan Digital Solutions &middot; WebSwan Media Network<br>designs@thewebswan.com &middot; (415) 877-0687<br>4689 Telegraph Ave, Oakland, CA 94609<br>Not the right person, or prefer no more emails? Just reply and let me know.</td></tr>'
    + "</table></div>";
}
