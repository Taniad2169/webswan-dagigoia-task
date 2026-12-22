// Count-only visit notices for Tania's public sites (first one: ads.webswanmedianetwork.com, the WSMN directory), Dec 21 2026.
// She asked: "add that to dispatch to give me a notification when people visit ads.webswanmedianetwork". Same rules as the
// games: no IP, name, email or cookie is read or stored. The page sends a random id made in the visitor's browser, new every
// day, only so one person reloading is not counted twice. Visits within MERGE_MS update ONE note in Dispatch's chat (his green
// dot lights again) so a busy hour is one note, not fifty. Pure functions: the Netlify side only does storage.
import { sourceStats, dayKey } from "./activity-stats.mjs";
export const SITE_KIND = "site-visit";
export const MERGE_MS = 30 * 60 * 1000;
const BOT = /bot|crawl|spider|slurp|headless|preview|facebookexternalhit|lighthouse|pingdom|uptime|monitor|curl|wget|python|node-fetch|axios/i;
export const isBot = (ua) => BOT.test(String(ua || "")) || !String(ua || "").trim();
export function cleanVisit(body) {
  const b = body && typeof body === "object" ? body : null;
  if (!b) return null;
  const sid = String(b.sid || "").replace(/[^a-z0-9]/gi, "").slice(0, 40);
  if (sid.length < 8) return null;
  const page = String(b.page || "/").toLowerCase().replace(/[^a-z0-9/_-]/g, "").slice(0, 40) || "/";
  return { site: String(b.site || "").toLowerCase().replace(/[^a-z]/g, "").slice(0, 12), sid, page };
}
const stamp = (ms) => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }) + " PT";
const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
export function siteNoticeText(state, src, label, now, page) {
  const st = sourceStats(state, src, now);
  return "👀 " + label + ": " + plural(st.today, "visitor", "visitors") + " today (" + dayKey(now) + "), " + st.last7 + " in the last 7 days. Latest at " + stamp(now) + (page && page !== "/" ? " on " + page : "") + ". Separate visits only; no names or contact details are kept.";
}
export function upsertSiteNotice(chat, text, now, newId, site) {
  const h = Array.isArray(chat) ? chat.slice() : [];
  const i = h.length - 1, last = i >= 0 ? h[i] : null;
  if (last && last.kind === SITE_KIND && last.site === site && now - Date.parse(last.at || 0) < MERGE_MS) h[i] = Object.assign({}, last, { id: newId, at: new Date(now).toISOString(), text });
  else h.push({ id: newId, at: new Date(now).toISOString(), role: "assistant", kind: SITE_KIND, site, from: "tracker", text });
  return h.slice(-500);
}
