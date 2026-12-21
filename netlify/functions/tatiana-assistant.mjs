// Tatiana: the API Tania's own assistant app talks to (project manager for email outreach, her tasks, her chats).
// Sign-in is the same Google (Firebase) sign-in as the rest of the office, and this function lets in ONLY Tania's two owner emails. Aleksander's login is refused here,
// exactly as Tania's is refused in his app. Everything is stored in this app's OWN blob store under one workspace name for Tania, so nothing is shared with Dispatch,
// with Aleksander's assistant or with any teammate's chat.
// Every message becomes a "turn" that a background worker answers (up to 15 minutes), so she can ask something big, close the app and come back to a green dot.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import webpush from "web-push";
import { verifyOwner, reply, cors } from "../lib/auth.mjs";
import {
  STORE_NAME, WORKSPACE, tasksKey, cleanTasks, TASK_LIMIT, LIMITS, userTurnPrefix, turnPrefix, turnKey, metaPrefix, metaKey, markerPrefix, markerKey, attachKey, attachPrefix, imgCountKey, cleanAttachments, hasAttachments, attachNote, contactsKey, healthKey, cleanContacts, cleanHealth, emptyHealth,
  newTurnId, dayPart, isTurnId, isChatId, idFromKey, titleFrom, countMarkers, cleanText, summarize,
} from "../lib/tatiana-assistant-core.mjs";

const store = () => getStore({ name: STORE_NAME, consistency: "strong" });

async function vapid(s) {
  let k = await s.get("vapid", { type: "json" });
  if (!k || !k.publicKey || !k.privateKey) { k = webpush.generateVAPIDKeys(); await s.setJSON("vapid", k); }
  return k;
}
async function jobKey() {
  const t = getStore({ name: "team", consistency: "strong" });
  let key = await t.get("job-key");
  if (!key) { key = crypto.randomBytes(24).toString("base64url"); await t.set("job-key", key); }
  return key;
}
const keysOf = async (s, prefix) => (await s.list({ prefix })).blobs.map((b) => b.key).sort();
async function loadTurns(s, email, chat) {
  const keys = (await keysOf(s, turnPrefix(email, chat))).slice(-LIMITS.listLimit);
  const rows = await Promise.all(keys.map((k) => s.get(k, { type: "json" }).catch(() => null)));
  return rows.filter(Boolean);
}
async function status(s, email) {
  const [u, p] = await Promise.all([keysOf(s, markerPrefix("u", email)), keysOf(s, markerPrefix("p", email))]);
  return countMarkers(u, p);
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "POST only" }, origin);
  // Only the owners (Tania's two Google accounts). Whichever she signs in with, it is ONE workspace: the same chats and tasks on every device.
  try { await verifyOwner(req); }
  catch { return reply(401, { error: "Please sign in with your Google account." }, origin); }
  const email = WORKSPACE;
  let b = {}; try { b = await req.json(); } catch {}
  const s = store();
  try {
    if (b.action === "status") {
      return reply(200, { ok: true, ...(await status(s, email)) }, origin);
    }

    if (b.action === "chats") {
      const keys = (await keysOf(s, metaPrefix(email))).slice(-LIMITS.chats);
      const metas = (await Promise.all(keys.map((k) => s.get(k, { type: "json" }).catch(() => null)))).filter(Boolean);
      const st = await status(s, email);
      const chats = metas.map((m) => ({ id: m.id, title: m.title, last: m.last || m.at, unseen: st.byChat[m.id] || 0, pending: st.pendingByChat[m.id] || 0 }))
        .sort((x, y) => (x.last < y.last ? 1 : -1));
      return reply(200, { ok: true, chats, unseen: st.unseen, pending: st.pending }, origin);
    }

    if (b.action === "list") {
      if (!isChatId(b.chat)) return reply(400, { error: "bad chat" }, origin);
      return reply(200, { ok: true, chat: b.chat, ...summarize(await loadTurns(s, email, b.chat)) }, origin);
    }

    if (b.action === "send") {
      const att = cleanAttachments(b);
      if (att.error) return reply(400, { error: att.error }, origin);
      const text = cleanText(b.text) || (hasAttachments(att) ? "Please look at what I attached." : "");
      if (!text) return reply(400, { error: "Type or paste something first." }, origin);
      const day = dayPart();
      const todayCount = (await keysOf(s, userTurnPrefix(email))).filter((k) => idFromKey(k).startsWith(day)).length;
      if (todayCount >= Math.max(LIMITS.perDay, 120)) return reply(429, { error: "That is the limit for today. Try again tomorrow." }, origin);
      if (att.images.length) {
        const n = Number(await s.get(imgCountKey(email, day), { type: "json" }).catch(() => 0)) || 0;
        if (n + att.images.length > LIMITS.imagesPerDay) return reply(429, { error: "That is the photo limit for today. Try again tomorrow, or type what is on the plate." }, origin);
        await s.setJSON(imgCountKey(email, day), n + att.images.length);
      }
      let chat = b.chat;
      const now = new Date().toISOString();
      if (chat) {
        if (!isChatId(chat)) return reply(400, { error: "bad chat" }, origin);
        const meta = await s.get(metaKey(email, chat), { type: "json" });
        if (!meta) return reply(404, { error: "That chat is gone. Start a new one." }, origin);
        await s.setJSON(metaKey(email, chat), { ...meta, last: now });
      } else {
        chat = newTurnId();
        await s.setJSON(metaKey(email, chat), { id: chat, title: titleFrom(text), at: now, last: now });
      }
      const id = newTurnId();
      const turn = { id, chat, ask: text, at: now, status: "pending", answer: "", provider: "", seen: false, att: attachNote(att) };
      if (hasAttachments(att)) await s.setJSON(attachKey(email, chat, id), att);
      await s.setJSON(turnKey(email, chat, id), turn);
      await s.set(markerKey("p", email, chat, id), "1");
      const base = process.env.URL || "https://webswan-billing.netlify.app";
      let started = false;
      try {
        const r = await fetch(base + "/.netlify/functions/tatiana-assistant-background", {
          method: "POST", headers: { "x-job-key": await jobKey(), "Content-Type": "application/json" }, body: JSON.stringify({ ws: email, chat, id }),
        });
        started = r.ok || r.status === 202;
      } catch {}
      if (!started) {
        await s.setJSON(turnKey(email, chat, id), { ...turn, status: "error", answer: "I could not start on that just now. Please send it again.", doneAt: new Date().toISOString() });
        await s.delete(markerKey("p", email, chat, id));
        await s.delete(attachKey(email, chat, id));
      }
      return reply(200, { ok: true, id, chat, started }, origin);
    }

    if (b.action === "seen") {
      if (!isChatId(b.chat)) return reply(400, { error: "bad chat" }, origin);
      for (const mk of await keysOf(s, markerPrefix("u", email, b.chat))) {
        const id = idFromKey(mk); const k = turnKey(email, b.chat, id); const t = await s.get(k, { type: "json" });
        if (t && !t.seen) await s.setJSON(k, { ...t, seen: true });
        await s.delete(mk);
      }
      return reply(200, { ok: true }, origin);
    }

    if (b.action === "delete_chat") {
      if (!isChatId(b.chat)) return reply(400, { error: "bad chat" }, origin);
      for (const k of await keysOf(s, turnPrefix(email, b.chat))) await s.delete(k);
      for (const k of await keysOf(s, attachPrefix(email, b.chat))) await s.delete(k);
      for (const kind of ["u", "p"]) for (const k of await keysOf(s, markerPrefix(kind, email, b.chat))) await s.delete(k);
      await s.delete(metaKey(email, b.chat));
      return reply(200, { ok: true }, origin);
    }

    if (b.action === "health_get") {
      return reply(200, { ok: true, health: cleanHealth(await s.get(healthKey(email), { type: "json" }).catch(() => null)) }, origin);
    }
    if (b.action === "health_set") {
      if (JSON.stringify(b.health || {}).length > LIMITS.healthChars) return reply(413, { error: "That is too much to save at once." }, origin);
      const h = cleanHealth(b.health); await s.setJSON(healthKey(email), h);
      return reply(200, { ok: true, health: h }, origin);
    }
    if (b.action === "contacts_get") {
      return reply(200, { ok: true, contacts: cleanContacts(await s.get(contactsKey(email), { type: "json" }).catch(() => null)) }, origin);
    }
    if (b.action === "contacts_set") {
      const list = cleanContacts(b.contacts); await s.setJSON(contactsKey(email), list);
      return reply(200, { ok: true, contacts: list }, origin);
    }
    if (b.action === "tasks_get") {
      return reply(200, { ok: true, tasks: cleanTasks(await s.get(tasksKey(email), { type: "json" }).catch(() => null)) }, origin);
    }
    if (b.action === "tasks_set") {
      if (JSON.stringify(b.tasks || []).length > 60000) return reply(413, { error: "That is too much to save at once." }, origin);
      const list = cleanTasks(b.tasks); await s.setJSON(tasksKey(email), list);
      return reply(200, { ok: true, tasks: list }, origin);
    }

    if (b.action === "push_key") {
      return reply(200, { ok: true, publicKey: (await vapid(s)).publicKey }, origin);
    }
    if (b.action === "push_subscribe") {
      const sub = b.subscription;
      if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || !sub.keys) return reply(400, { error: "bad subscription" }, origin);
      const k = "push:" + email; const list = (await s.get(k, { type: "json" })) || [];
      const next = [...list.filter((x) => x.endpoint !== sub.endpoint), { endpoint: sub.endpoint, keys: sub.keys }].slice(-5);
      await s.setJSON(k, next);
      return reply(200, { ok: true }, origin);
    }
    if (b.action === "push_unsubscribe") {
      const k = "push:" + email; const list = (await s.get(k, { type: "json" })) || [];
      await s.setJSON(k, list.filter((x) => x.endpoint !== String(b.endpoint || "")));
      return reply(200, { ok: true }, origin);
    }
    return reply(400, { error: "unknown action" }, origin);
  } catch (e) {
    console.log("tatiana-assistant error:", String(e && e.message || e).slice(0, 200));
    return reply(500, { error: "Something went wrong on my side. Please try again." }, origin);
  }
};
