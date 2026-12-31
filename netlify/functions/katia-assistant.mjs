// Katia: the API Franz Lambert II's own assistant app talks to (his chats, tasks, phone book and leads, his Google connection).
// Sign-in is the same Google (Firebase) sign-in as the rest of the office, and this function lets in ONLY Franz's own Google account (franzlambert2@gmail.com).
// Tania's and every teammate's login is refused here: this is his private assistant. Everything is stored in this app's OWN blob store under one workspace name.
// Every message becomes a "turn" that a background worker answers (up to 15 minutes), so he can ask something big, close the app and come back.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { verifyOwner, reply, cors } from "../lib/auth.mjs";
import {
  STORE_NAME, WORKSPACE, KATIA_EMAIL, tasksKey, leadsKey, contactsKey, bridgeKey, cleanTasks, cleanLeads, cleanContacts, LIMITS, userTurnPrefix, turnPrefix, turnKey, metaPrefix, metaKey, markerPrefix, markerKey,
  cleanAttachments, hasAttachments, attachKey, attachPrefix, attachNote, newTurnId, dayPart, isTurnId, isChatId, idFromKey, titleFrom, countMarkers, cleanText, summarize, BRIDGE_URL_OK,
} from "../lib/katia-assistant-core.mjs";
import { newSecret, scriptCode, bridgeCall, loadBridge } from "../lib/katia-bridge.mjs";

const store = () => getStore({ name: STORE_NAME, consistency: "strong" });
async function jobKey() {
  const t = getStore({ name: "team", consistency: "strong" });
  let key = await t.get("job-key");
  if (!key) { key = crypto.randomBytes(24).toString("base64url"); await t.set("job-key", key); }
  return key;
}
const keysOf = async (s, prefix) => (await s.list({ prefix })).blobs.map((b) => b.key).sort();
async function loadTurns(s, ws, chat) {
  const keys = (await keysOf(s, turnPrefix(ws, chat))).slice(-LIMITS.listLimit);
  return (await Promise.all(keys.map((k) => s.get(k, { type: "json" }).catch(() => null)))).filter(Boolean);
}
async function status(s, ws) {
  const [u, p] = await Promise.all([keysOf(s, markerPrefix("u", ws)), keysOf(s, markerPrefix("p", ws))]);
  return countMarkers(u, p);
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "POST only" }, origin);
  // ONLY Franz. verifyOwner also lets Tania's two accounts through, so the address is checked again here.
  let who = ""; try { who = await verifyOwner(req, [KATIA_EMAIL]); } catch { return reply(401, { error: "Please sign in with your Google account." }, origin); }
  if (String(who).toLowerCase() !== KATIA_EMAIL) return reply(401, { error: "Please sign in with your Google account." }, origin);
  const ws = WORKSPACE;
  let b = {}; try { b = await req.json(); } catch {}
  const s = store();
  try {
    if (b.action === "status") return reply(200, { ok: true, ...(await status(s, ws)) }, origin);

    if (b.action === "chats") {
      const keys = (await keysOf(s, metaPrefix(ws))).slice(-LIMITS.chats);
      const metas = (await Promise.all(keys.map((k) => s.get(k, { type: "json" }).catch(() => null)))).filter(Boolean);
      const st = await status(s, ws);
      const chats = metas.map((m) => ({ id: m.id, title: m.title, last: m.last || m.at, unseen: st.byChat[m.id] || 0, pending: st.pendingByChat[m.id] || 0 })).sort((x, y) => (x.last < y.last ? 1 : -1));
      return reply(200, { ok: true, chats, unseen: st.unseen, pending: st.pending }, origin);
    }

    if (b.action === "list") {
      if (!isChatId(b.chat)) return reply(400, { error: "bad chat" }, origin);
      return reply(200, { ok: true, chat: b.chat, ...summarize(await loadTurns(s, ws, b.chat)) }, origin);
    }

    if (b.action === "send") {
      const att = cleanAttachments(b);
      if (att.error) return reply(400, { error: att.error }, origin);
      if (att.images.length) return reply(400, { error: "I cannot read photos yet. Please type what is on it, or paste the text." }, origin);
      const text = cleanText(b.text) || (hasAttachments(att) ? "Please look at what I attached." : "");
      if (!text) return reply(400, { error: "Type or paste something first." }, origin);
      const day = dayPart();
      const todayCount = (await keysOf(s, userTurnPrefix(ws))).filter((k) => idFromKey(k).startsWith(day)).length;
      if (todayCount >= Math.max(LIMITS.perDay, 120)) return reply(429, { error: "That is the limit for today. Try again tomorrow." }, origin);
      let chat = b.chat; const now = new Date().toISOString();
      if (chat) {
        if (!isChatId(chat)) return reply(400, { error: "bad chat" }, origin);
        const meta = await s.get(metaKey(ws, chat), { type: "json" });
        if (!meta) return reply(404, { error: "That chat is gone. Start a new one." }, origin);
        await s.setJSON(metaKey(ws, chat), { ...meta, last: now });
      } else {
        chat = newTurnId();
        await s.setJSON(metaKey(ws, chat), { id: chat, title: titleFrom(text), at: now, last: now });
      }
      const id = newTurnId();
      const turn = { id, chat, ask: text, at: now, status: "pending", answer: "", provider: "", seen: false, att: attachNote(att) };
      if (hasAttachments(att)) await s.setJSON(attachKey(ws, chat, id), att);
      await s.setJSON(turnKey(ws, chat, id), turn);
      await s.set(markerKey("p", ws, chat, id), "1");
      const base = process.env.URL || "https://webswan-billing.netlify.app";
      let started = false;
      try {
        const r = await fetch(base + "/.netlify/functions/katia-assistant-background", { method: "POST", headers: { "x-job-key": await jobKey(), "Content-Type": "application/json" }, body: JSON.stringify({ ws, chat, id }) });
        started = r.ok || r.status === 202;
      } catch {}
      if (!started) {
        await s.setJSON(turnKey(ws, chat, id), { ...turn, status: "error", answer: "I could not start on that just now. Please send it again.", doneAt: new Date().toISOString() });
        await s.delete(markerKey("p", ws, chat, id)); await s.delete(attachKey(ws, chat, id));
      }
      return reply(200, { ok: true, id, chat, started }, origin);
    }

    if (b.action === "seen") {
      if (!isChatId(b.chat)) return reply(400, { error: "bad chat" }, origin);
      for (const mk of await keysOf(s, markerPrefix("u", ws, b.chat))) {
        const id = idFromKey(mk); const k = turnKey(ws, b.chat, id); const t = await s.get(k, { type: "json" });
        if (t && !t.seen) await s.setJSON(k, { ...t, seen: true });
        await s.delete(mk);
      }
      return reply(200, { ok: true }, origin);
    }

    if (b.action === "delete_chat") {
      if (!isChatId(b.chat)) return reply(400, { error: "bad chat" }, origin);
      for (const k of await keysOf(s, turnPrefix(ws, b.chat))) await s.delete(k);
      for (const k of await keysOf(s, attachPrefix(ws, b.chat))) await s.delete(k);
      for (const kind of ["u", "p"]) for (const k of await keysOf(s, markerPrefix(kind, ws, b.chat))) await s.delete(k);
      await s.delete(metaKey(ws, b.chat));
      return reply(200, { ok: true }, origin);
    }

    if (b.action === "contacts_get") return reply(200, { ok: true, contacts: cleanContacts(await s.get(contactsKey(ws), { type: "json" }).catch(() => null)) }, origin);
    if (b.action === "contacts_set") { const list = cleanContacts(b.contacts); await s.setJSON(contactsKey(ws), list); return reply(200, { ok: true, contacts: list }, origin); }
    if (b.action === "tasks_get") return reply(200, { ok: true, tasks: cleanTasks(await s.get(tasksKey(ws), { type: "json" }).catch(() => null)) }, origin);
    if (b.action === "tasks_set") {
      if (JSON.stringify(b.tasks || []).length > 60000) return reply(413, { error: "That is too much to save at once." }, origin);
      const list = cleanTasks(b.tasks); await s.setJSON(tasksKey(ws), list); return reply(200, { ok: true, tasks: list }, origin);
    }
    if (b.action === "leads_get") return reply(200, { ok: true, leads: cleanLeads(await s.get(leadsKey(ws), { type: "json" }).catch(() => null)) }, origin);
    if (b.action === "leads_set") {
      if (JSON.stringify(b.leads || []).length > 200000) return reply(413, { error: "That is too much to save at once." }, origin);
      const list = cleanLeads(b.leads); await s.setJSON(leadsKey(ws), list); return reply(200, { ok: true, leads: list }, origin);
    }

    // His Google connection (Setup tab). bridge_get makes his secret on first use and returns the script he pastes; bridge_set saves the web-app address after a test call.
    if (b.action === "bridge_get") {
      let st = await loadBridge(s, ws);
      if (!st || !st.secret) { st = { secret: newSecret(), url: "" }; await s.setJSON(bridgeKey(ws), st); }
      return reply(200, { ok: true, connected: !!st.url, account: st.account || "", script: scriptCode(st.secret) }, origin);
    }
    if (b.action === "bridge_set") {
      const url = String(b.url || "").trim();
      if (!BRIDGE_URL_OK.test(url)) return reply(400, { error: "That does not look like the Web app address from Google. It starts with https://script.google.com/macros/s/ and ends with /exec." }, origin);
      const st = await loadBridge(s, ws);
      if (!st || !st.secret) return reply(400, { error: "Open Setup again to get your script first." }, origin);
      let r; try { r = await bridgeCall({ url, secret: st.secret }, { action: "ping" }); } catch (e) { return reply(400, { error: String(e.message || e).slice(0, 200) }, origin); }
      await s.setJSON(bridgeKey(ws), { ...st, url, account: String(r.account || "").slice(0, 120) });
      return reply(200, { ok: true, account: r.account || "" }, origin);
    }
    if (b.action === "calendar_get") {
      const st = await loadBridge(s, ws);
      if (!st || !st.url) return reply(200, { ok: true, connected: false, events: [] }, origin);
      const from = new Date(); const to = new Date(from.getTime() + 14 * 864e5);
      try { const r = await bridgeCall(st, { action: "agenda", from: from.toISOString(), to: to.toISOString() }); return reply(200, { ok: true, connected: true, events: Array.isArray(r.events) ? r.events.slice(0, 60) : [] }, origin); }
      catch (e) { return reply(200, { ok: true, connected: true, events: [], error: String(e.message || e).slice(0, 160) }, origin); }
    }
    return reply(400, { error: "unknown action" }, origin);
  } catch (e) {
    console.log("katia-assistant error:", String(e && e.message || e).slice(0, 200));
    return reply(500, { error: "Something went wrong on my side. Please try again." }, origin);
  }
};
