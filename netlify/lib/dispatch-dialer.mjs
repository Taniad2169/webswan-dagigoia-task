// Dispatch -> dialer (Tania, Dec 7 2026): "dispatch should be able to search leads and correctly add them to my dialer
// per my instruction." Dispatch may emit ((DIALER ADD: ...)) ONLY when Tania asked him to in that very message; this
// pure planner decides what is actually allowed into the voice queue, so a hallucinated or careless tag can never
// put a bad lead in front of a caller. It never places a call -- the normal dialer windows and gates still decide that.
import { e164 } from "./callback-dedupe.mjs";

// Jenna only for now (Tania, Dec 7: Jenna is the only caller on the dialer; George, Monica, Alek, Sebastien and
// rachelout are off, Rebecca is on-demand, Rachel is inbound-only).
export const DISPATCH_DIALER_AGENTS = ["jenna"];
export const DISPATCH_DIALER_VERTICALS = ["doctor", "attorney"];
export const DISPATCH_DIALER_MAX = 50;

const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, n);

// items: parsed tag field objects; queue: the voice-studio queue ({leads:[...]}), recentPhones: Set of E.164 numbers
// already dialed today. Returns { accepted: [lead...], rejected: [{name, reason}] }.
export function planDialerAdds(items, queue, recentPhones = new Set(), now = Date.now()) {
  const accepted = [], rejected = [];
  const inQueue = new Set(((queue && queue.leads) || []).map((l) => e164(l.phone)).filter(Boolean));
  const seen = new Set();
  const list = Array.isArray(items) ? items : [];
  list.forEach((x, i) => {
    const label = clean((x && (x.business || x.name)) || "lead " + (i + 1), 80);
    if (accepted.length >= DISPATCH_DIALER_MAX) { rejected.push({ name: label, reason: "over the " + DISPATCH_DIALER_MAX + " per request limit" }); return; }
    const phone = e164(x && x.phone), st = clean(x && x.state, 2).toUpperCase();
    const agent = clean(x && x.agent, 20).toLowerCase() || "jenna";
    const vertical = clean(x && x.vertical, 20).toLowerCase();
    if (!clean(x && (x.name || x.business), 160)) return rejected.push({ name: label, reason: "no name or business" });
    if (!phone) return rejected.push({ name: label, reason: "no valid US phone number" });
    if (!/^[A-Z]{2}$/.test(st)) return rejected.push({ name: label, reason: "no 2-letter state" });
    if (!DISPATCH_DIALER_AGENTS.includes(agent)) return rejected.push({ name: label, reason: agent + " is not on the dialer through Dispatch (Jenna only)" });
    if (!DISPATCH_DIALER_VERTICALS.includes(vertical)) return rejected.push({ name: label, reason: "vertical must be doctor or attorney" });
    if (inQueue.has(phone) || seen.has(phone)) return rejected.push({ name: label, reason: "duplicate: that number is already in the dialer queue" });
    if (recentPhones.has(phone)) return rejected.push({ name: label, reason: "duplicate: already dialed today" });
    seen.add(phone);
    accepted.push({ id: "dsp-" + now.toString(36) + "-" + String(i + 1).padStart(2, "0"), name: clean(x.name, 120), business: clean(x.business, 160), phone, state: st, agent, lang: "en", mode: "selling", task: "", findings: clean(x.findings, 900), campaign: clean(x.campaign, 120) || "Dispatch: added for Tania", vertical, status: "queued", addedAt: now });
  });
  return { accepted, rejected };
}

// ---- Dialer control (Tania, Dec 7 2026: "set up the dialer for calls, turn it on, turn it off without making any mistakes") ----
const HM = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || "")) ? String(v) : null;
const DAYS = ["mon", "tue", "wed", "thu"]; // no Friday campaign calls (Tania, Nov 7)
const TZS = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles"];
const ALLOWED_KEYS = ["start", "end", "start2", "end2", "perwindow", "days", "tz"];

// change: fields parsed from the tag. Returns { settings } (the full new settings) or { error }. Never touches settings.agent.
export function planDialerSettings(current, change) {
  const c = current || {}, f = change || {};
  const bad = Object.keys(f).filter((k) => !ALLOWED_KEYS.includes(k));
  if (bad.length) return { error: "unknown setting(s): " + bad.join(", ") + " (allowed: start, end, start2, end2, perWindow, days, tz)" };
  const n = Object.assign({}, c, { start2: c.start2 || "", end2: c.end2 || "" }); // agent, perMinute etc. stay exactly as they are
  if ("start" in f) { if (!HM(f.start)) return { error: "start must be HH:MM (24h)" }; n.start = f.start; }
  if ("end" in f) { if (!HM(f.end)) return { error: "end must be HH:MM (24h)" }; n.end = f.end; }
  if ("start2" in f) { if (f.start2 === "" || /^none$/i.test(f.start2)) n.start2 = ""; else if (!HM(f.start2)) return { error: "start2 must be HH:MM (24h) or none" }; else n.start2 = f.start2; }
  if ("end2" in f) { if (f.end2 === "" || /^none$/i.test(f.end2)) n.end2 = ""; else if (!HM(f.end2)) return { error: "end2 must be HH:MM (24h) or none" }; else n.end2 = f.end2; }
  if ("tz" in f) { if (!TZS.includes(f.tz)) return { error: "tz must be one of " + TZS.join(", ") }; n.tz = f.tz; }
  if ("perwindow" in f) { const v = parseInt(f.perwindow, 10); if (!Number.isFinite(v) || v < 0 || v > 300) return { error: "perWindow must be 0 to 300" }; n.perWindow = v; }
  if ("days" in f) { const d = String(f.days).toLowerCase().split(/[,\s]+/).filter(Boolean); if (!d.length || d.some((x) => !DAYS.includes(x))) return { error: "days must be from mon, tue, wed, thu (no Friday campaign calls)" }; n.days = [...new Set(d)]; }
  if (!n.start || !n.end || n.end <= n.start) return { error: "end must be after start" };
  if ((n.start2 || n.end2) && (!n.start2 || !n.end2 || n.end2 <= n.start2 || (n.start2 < n.end && n.end2 > n.start))) return { error: "the second window needs a start and end, after the first, with no overlap" };
  return { settings: n };
}

export function dialerSummary(q, now = Date.now()) {
  const leads = (q && q.leads) || [], st = (q && q.settings) || {};
  const by = {}; for (const l of leads) if (l.status === "queued") { const k = (l.agent || "none") + " / " + (l.vertical || "-"); by[k] = (by[k] || 0) + 1; }
  const queued = Object.entries(by).map(([k, v]) => v + " " + k).join(", ") || "nothing queued";
  const w1 = st.start + "-" + st.end, w2 = st.start2 && st.end2 ? " and " + st.start2 + "-" + st.end2 : "";
  return "Dialer is " + (q && q.paused ? "PAUSED" + (q.pauseReason ? " (" + q.pauseReason + ")" : "") : "ON") + ". Windows " + w1 + w2 + " " + String(st.tz || "").replace("America/", "") + ", " + (st.days || []).join("/") + ", " + st.perWindow + " per window. Queued: " + queued + ". Silenced agents: " + (Object.entries((q && q.silencedAgents) || {}).map(([a, u]) => a + " until " + u).join(", ") || "none") + ".";
}
