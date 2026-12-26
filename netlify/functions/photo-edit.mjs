// Tania's own picture editor (Dec 24 2026): Mitsouko's tools on the team page and the Video Maker call this to fix an old photo,
// remove a person or object, or make a holiday or special-day picture. Owner-only (her two Google accounts), a daily cap, and the
// original picture is never overwritten: the edit comes back as a new picture. About 4 cents an edit on the Gemini key.
// Rosie's public page does NOT use this; it has its own paid, per-piece path.
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS } from "../lib/auth.mjs";
import { PHOTO_MODES, buildEditPrompt, checkImage, geminiEditImage, verifyAnyOwner } from "../lib/photo-edit.mjs";

const DAILY_CAP = () => Math.max(1, parseInt(process.env.PHOTO_EDIT_DAILY || "60", 10) || 60);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  let email; try { email = await verifyAnyOwner((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")); } catch (e) { return reply(401, { error: "Please sign in again." }, origin); }
  let b; try { b = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }
  const mode = String(b.mode || "");
  if (!PHOTO_MODES.includes(mode)) return reply(400, { error: "Unknown picture job." }, origin);
  let prompt, img;
  let img2 = null;
  try { prompt = buildEditPrompt(mode, b.details); img = mode === "create" ? null : checkImage(b.image); if (mode === "bgphoto") { if (!b.image2) throw new Error("Add the background picture too."); img2 = checkImage(b.image2); } } catch (e) { return reply(400, { error: e.message }, origin); }
  const st = getStore({ name: "photo-edit-usage", consistency: "strong" });
  const key = "day/" + today();
  let used = 0; try { used = ((await st.get(key, { type: "json" })) || {}).n || 0; } catch (e) { /* counter is best-effort */ }
  if (used >= DAILY_CAP()) return reply(429, { error: "That's today's limit of " + DAILY_CAP() + " picture edits. It resets tomorrow." }, origin);
  try {
    const out = await geminiEditImage(img, prompt, fetch, process.env.GEMINI_API_KEY, img2);
    try { await st.setJSON(key, { n: used + 1, last: new Date().toISOString(), by: email }); } catch (e) { /* never lose the picture over a counter */ }
    return reply(200, { ok: true, image: out.data, mime: out.mime, left: DAILY_CAP() - used - 1, note: "Check faces and details before you use it: AI edits can change small things. Your original is untouched." }, origin);
  } catch (e) { return reply(502, { error: e.message }, origin); }
};
