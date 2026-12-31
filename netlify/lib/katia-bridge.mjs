// Katia's own Google bridge, Dec 30 2026. Franz pastes a short Apps Script into HIS OWN Google account (franzlambert2@gmail.com) and gives the app the
// web-app address. The script can only: say hello, read the inbox, read the calendar, and SAVE a Gmail draft. It cannot send, delete, or move anything.
// The secret is made here and stored with his workspace; it is shown to him only inside the script he pastes.
import crypto from "node:crypto";
import { bridgeKey, BRIDGE_URL_OK } from "./katia-assistant-core.mjs";

export const newSecret = () => crypto.randomBytes(24).toString("base64url");

// The code Franz pastes into script.google.com (secret filled in). Read-only except for saving drafts.
export function scriptCode(secret) {
  return `// Katia's Google bridge for Franz: lets Katia read your inbox and calendar and SAVE email drafts. It can never send, delete or move anything.
// Paste into script.google.com > New project (signed in as franzlambert2@gmail.com), then Deploy > New deployment > Web app
// (Execute as: Me, Who has access: Anyone). Approve the Gmail and Calendar permissions Google shows you. Copy the Web app URL into Katia's Setup.
const SECRET = '${secret}';
function doPost(e) {
  var b = {};
  try { b = JSON.parse(e.postData.contents); } catch (x) {}
  if (b.secret !== SECRET) return out({ error: 'not allowed' });
  try {
    if (b.action === 'ping') return out({ ok: true, account: Session.getEffectiveUser().getEmail() });
    if (b.action === 'inbox') {
      var threads = GmailApp.search(String(b.query || 'in:inbox newer_than:3d'), 0, Math.min(Number(b.max) || 20, 40));
      return out({ emails: threads.map(function (t) { var m = t.getMessages(); var last = m[m.length - 1];
        return { from: last.getFrom(), subject: t.getFirstMessageSubject(), date: last.getDate().toISOString(), unread: t.isUnread(), snippet: last.getPlainBody().replace(/\\s+/g, ' ').slice(0, 500) }; }) });
    }
    if (b.action === 'agenda') {
      var from = new Date(b.from || Date.now()), to = new Date(b.to || (Date.now() + 7 * 86400000));
      var evs = CalendarApp.getDefaultCalendar().getEvents(from, to).slice(0, 60).map(function (ev) { return { title: ev.getTitle(), start: ev.getStartTime().toISOString(), end: ev.getEndTime().toISOString(), where: ev.getLocation() }; });
      return out({ events: evs });
    }
    if (b.action === 'draft') {
      if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(String(b.to || ''))) return out({ error: 'bad recipient' });
      var d = GmailApp.createDraft(b.to, String(b.subject || '').slice(0, 200), String(b.text || '').slice(0, 30000));
      return out({ ok: true, draftId: d.getId() });
    }
    return out({ error: 'unknown action' });
  } catch (err) { return out({ error: String(err && err.message || err) }); }
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
`;
}

// state: { url, secret } as stored; body: { action, ... }. Only the four actions the script knows are ever sent.
export async function bridgeCall(state, body, ms = 14000) {
  if (!state || !state.url || !state.secret) throw new Error("Your Google is not connected yet. Open Setup in the app and finish the three steps.");
  if (!BRIDGE_URL_OK.test(state.url)) throw new Error("The Google link in Setup does not look right.");
  const r = await fetch(state.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ ...body, secret: state.secret }), redirect: "follow", signal: AbortSignal.timeout(ms) });
  const text = await r.text(); let d; try { d = JSON.parse(text); } catch { throw new Error("The Google script did not answer correctly (is it deployed as a web app for Anyone?)."); }
  if (d.error) throw new Error("Google: " + String(d.error).slice(0, 120));
  return d;
}
export async function loadBridge(s, ws) { return (await s.get(bridgeKey(ws), { type: "json" }).catch(() => null)) || null; }
