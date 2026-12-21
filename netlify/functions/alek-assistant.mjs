// Aleksander's Assistant: the API his phone app talks to.
// Sign-in is Tania's Google (Firebase) sign-in, but this function lets in ONLY Aleksander's own email (and Tania's owner emails).
// Nobody else can read or write anything here. He cannot reach any other WebSwan function from this sign-in.
// Every message becomes a "turn" that a background worker answers (up to 15 minutes), so he can ask something big,
// close the app and come back to a green dot.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import webpush from "web-push";
import { verifyOwner, reply, cors } from "../lib/auth.mjs";
import { ALEK_EMAIL, LIMITS, turnPrefix, turnKey, newTurnId, dayPart, isTurnId, cleanText, summarize } from "../lib/alek-assistant-core.mjs";

const store = () => getStore({ name: "alek-assistant", consistency: "strong" });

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
async function loadTurns(s, email) {
  const { blobs } = await s.list({ prefix: turnPrefix(email) });
  const keys = blobs.map((b) => b.key).sort().slice(-LIMITS.listLimit);
  const rows = await Promise.all(keys.map((k) => s.get(k, { type: "json" }).catch(() => null)));
  return rows.filter(Boolean);
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "POST only" }, origin);
  let email;
  try { email = await verifyOwner(req, [ALEK_EMAIL]); }
  catch { return reply(401, { error: "Please sign in with your Google account." }, origin); }
  let b = {}; try { b = await req.json(); } catch {}
  const s = store();
  try {
    if (b.action === "list") {
      return reply(200, { ok: true, ...summarize(await loadTurns(s, email)) }, origin);
    }

    if (b.action === "send") {
      const text = cleanText(b.text);
      if (!text) return reply(400, { error: "Type or paste something first." }, origin);
      const today = await s.list({ prefix: turnPrefix(email) + dayPart() });
      if (today.blobs.length >= LIMITS.perDay) return reply(429, { error: "That is the limit for today. Try again tomorrow." }, origin);
      const id = newTurnId();
      const turn = { id, ask: text, at: new Date().toISOString(), status: "pending", answer: "", provider: "", seen: false };
      await s.setJSON(turnKey(email, id), turn);
      const base = process.env.URL || "https://webswan-billing.netlify.app";
      let started = false;
      try {
        const r = await fetch(base + "/.netlify/functions/alek-assistant-background", {
          method: "POST", headers: { "x-job-key": await jobKey(), "Content-Type": "application/json" }, body: JSON.stringify({ email, id }),
        });
        started = r.ok || r.status === 202;
      } catch {}
      if (!started) {
        await s.setJSON(turnKey(email, id), { ...turn, status: "error", answer: "I could not start on that just now. Please send it again.", doneAt: new Date().toISOString() });
      }
      return reply(200, { ok: true, id, started }, origin);
    }

    if (b.action === "seen") {
      const ids = (Array.isArray(b.ids) ? b.ids : []).filter(isTurnId).slice(0, 80);
      for (const id of ids) {
        const k = turnKey(email, id); const t = await s.get(k, { type: "json" });
        if (t && (t.status === "done" || t.status === "error") && !t.seen) await s.setJSON(k, { ...t, seen: true });
      }
      return reply(200, { ok: true }, origin);
    }

    if (b.action === "delete") {
      if (!isTurnId(b.id)) return reply(400, { error: "bad id" }, origin);
      await s.delete(turnKey(email, b.id));
      return reply(200, { ok: true }, origin);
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
    console.log("alek-assistant error:", String(e && e.message || e).slice(0, 200));
    return reply(500, { error: "Something went wrong on my side. Please try again." }, origin);
  }
};
