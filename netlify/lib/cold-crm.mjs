// Tania, Dec 21 2026, her words: "a little simple CRM on my side ... every email that were sent I see there with a check box next to
// each to select and push to either my CRM or WorkPilot ... name, company name, phone number, email, comment box for 500 chars ...
// a purple color code would make me know they came from dispatch cold email outreach ... then I can assign them for either dialer
// call, Rebecca call or Jonathan call."
// This is the list behind that screen. Every cold email Eva saves for Tatiana, Dispatch or Kobe is logged here with whatever the
// hand-off told her (name, company, phone, website), and WorkPilot reads and edits the list through the owner-only cold-crm function.
// Nothing here sends mail, places calls or touches the cold-email daily cap (cold-email.mjs owns that).
import { getStore } from "@netlify/blobs";

export const CRM_KEY = "cold-crm";
export const CRM_MAX_ROWS = 500;
export const COMMENT_MAX = 500;
const store = () => getStore({ name: "team", consistency: "strong" });
export const defaultCrmStore = {
  get: async () => { try { const v = await store().get(CRM_KEY, { type: "json" }); return Array.isArray(v) ? v : []; } catch (e) { return []; } },
  set: async (rows) => { await store().setJSON(CRM_KEY, rows); }
};

const clip = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// Pulls "name: ...; company: ...; phone: ...; website: ..." style facts out of the hand-off text Eva was given. Anything missing stays
// empty and Tania can type it in on the screen; nothing is invented.
export function parseLeadInfo(text) {
  const t = String(text || "");
  const grab = (keys) => {
    for (const k of keys) {
      const m = t.match(new RegExp("(?:^|[;\\n(,])\\s*" + k + "\\s*[:=]\\s*([^;\\n]{1,160})", "i"));
      if (m) { const v = clip(m[1].replace(/\)+\s*$/, ""), 160); return /^(none|n\/a|na|unknown|not known|tbd|-+)\.?$/i.test(v) ? "" : v; }
    }
    return "";
  };
  const phone = grab(["phone", "phone number", "tel"]);
  return {
    name: grab(["name", "contact", "decision maker", "decision-maker", "doctor", "attorney", "owner"]),
    company: grab(["practice", "company", "business", "firm"]),
    phone: /\d{7,}/.test(phone.replace(/\D/g, "")) ? phone : "",
    website: grab(["website", "site", "url"]),
    state: grab(["state"])
  };
}

// Pure: newest first, capped. Same address on a later day is a new row (it is a new email).
export function crmAdd(rows, entry, now = new Date()) {
  const list = Array.isArray(rows) ? rows.slice() : [];
  const to = clip(entry.to, 120).toLowerCase();
  const row = {
    id: now.getTime().toString(36) + Math.random().toString(36).slice(2, 6),
    at: now.toISOString(),
    to, subject: clip(entry.subject, 200),
    by: clip(entry.by, 20),
    name: clip(entry.name, 120), company: clip(entry.company, 160), phone: clip(entry.phone, 40),
    website: clip(entry.website, 200), state: clip(entry.state, 40),
    comment: clip(entry.comment, COMMENT_MAX),
    status: "drafted"
  };
  list.unshift(row);
  return list.slice(0, CRM_MAX_ROWS);
}

// Pure: only these fields can be edited from the screen, each clipped; the comment is held to 500 characters.
export function crmUpdate(rows, id, fields) {
  const f = fields || {};
  let hit = false;
  const out = (rows || []).map((r) => {
    if (r.id !== id) return r;
    hit = true;
    const n = Object.assign({}, r);
    if ("name" in f) n.name = clip(f.name, 120);
    if ("company" in f) n.company = clip(f.company, 160);
    if ("phone" in f) n.phone = clip(f.phone, 40);
    if ("website" in f) n.website = clip(f.website, 200);
    if ("comment" in f) n.comment = clip(f.comment, COMMENT_MAX);
    if ("to" in f && EMAIL_RE.test(String(f.to || "").trim())) n.to = clip(f.to, 120).toLowerCase();
    return n;
  });
  return { rows: out, hit };
}

export function crmMarkPushed(rows, ids, at = new Date()) {
  const set = new Set((ids || []).map(String));
  let n = 0;
  const out = (rows || []).map((r) => { if (!set.has(r.id) || r.pushedAt) return r; n++; return Object.assign({}, r, { pushedAt: at.toISOString() }); });
  return { rows: out, n };
}

export function crmHide(rows, ids) {
  const set = new Set((ids || []).map(String));
  return (rows || []).filter((r) => !set.has(r.id));
}

// Best effort: a draft turns "sent" when Gmail's Sent mail shows a message to that address from after the draft was saved.
// Any failure leaves the row as "drafted" (never guessed). At most `max` rows are checked per call, newest first.
const SAFE_ADDR = /^[\w.+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
export async function crmRefreshSent(rows, scriptCall, { max = 12, now = new Date(), timeoutMs = 8000 } = {}) {
  if (typeof scriptCall !== "function") return { rows, changed: 0, checked: 0, error: "" };
  const todo = rows.filter((r) => r.status === "drafted" && SAFE_ADDR.test(r.to) && now - Date.parse(r.at) < 30 * 864e5).slice(0, max);
  let changed = 0, failed = 0;
  const found = new Map();
  await Promise.all(todo.map(async (r) => {
    try {
      const days = Math.max(1, Math.ceil((now - Date.parse(r.at)) / 864e5) + 1);
      const res = await Promise.race([scriptCall({ action: "inbox", query: "in:sent to:" + r.to + " newer_than:" + days + "d", max: 1 }), new Promise((_, rej) => setTimeout(() => rej(new Error("timed out")), timeoutMs))]);
      if (res && Array.isArray(res.emails) && res.emails.length) found.set(r.id, true);
    } catch (e) { failed++; }
  }));
  const out = rows.map((r) => { if (!found.get(r.id)) return r; changed++; return Object.assign({}, r, { status: "sent", sentAt: now.toISOString() }); });
  return { rows: out, changed, checked: todo.length, error: failed ? failed + " of " + todo.length + " could not be checked in Gmail, so those still show as drafted" : "" };
}

// What WorkPilot needs to build a lead from a row (purple "Dispatch cold email").
export const publicRow = (r) => ({
  id: r.id, at: r.at, to: r.to, subject: r.subject, by: r.by, name: r.name, company: r.company, phone: r.phone,
  website: r.website, state: r.state, comment: r.comment, status: r.status, sentAt: r.sentAt || "", pushedAt: r.pushedAt || ""
});
