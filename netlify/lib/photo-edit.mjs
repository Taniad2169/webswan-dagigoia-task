// Picture editing for Tania's office (Dec 24 2026): fix an old photo, remove a person or object, make a holiday or special-day
// picture. Engine: Gemini image model (the same one Jimmy already uses for post pictures), about 4 cents an edit. This file holds
// the prompts, the input checks and the Gemini call. The function that serves it is netlify/functions/photo-edit.mjs.
import crypto from "node:crypto";

// Dec 25 2026: "bgphoto" = new background taken from a second picture (Aleksandra's Smart edits).
// Dec 25 2026: "create" = a brand-new picture from a description only, no photo uploaded (like Gemini).
export const PHOTO_MODES = ["restore", "remove", "holiday", "special", "background", "bgphoto", "create"];
const MAX_BYTES = 4 * 1024 * 1024;
const MIMES = ["image/jpeg", "image/png", "image/webp"];
export const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

const KEEP = "Keep every person's face, expression, age, skin tone, body and pose exactly as in the photo; never beautify, slim, age or change anyone. Keep everything not mentioned unchanged. Do not add text, watermarks or logos unless asked.";
const NEVER = "Refuse (return no picture) if the photo is an ID, passport, licence, certificate or other legal document, or if the request would make a sexual, violent or humiliating picture, or would pass a fake picture off as real evidence.";

export function buildEditPrompt(mode, details) {
  const d = clean(details, 400);
  if (mode === "restore") return `Restore this old or damaged photograph. Remove scratches, creases, folds, dust, stains and tears; reduce fading, blur and noise; even out the colour and contrast so it looks clean and natural. ${d ? "Extra wishes from the owner: " + d + ". " : ""}If it is black and white keep it black and white unless colour is asked for above. Do not add or remove any person or object. ${KEEP} ${NEVER}`;
  if (mode === "remove") {
    if (!d) throw new Error("Tell me who or what to remove (for example: the man in the grey jacket on the right, or the trash can behind us).");
    return `Remove only this from the photo: ${d}. Fill the empty area so it looks natural and matches the surrounding background, lighting and texture, with no blur, smear or ghost left behind. Do not remove anyone or anything else. ${KEEP} ${NEVER}`;
  }
  if (mode === "holiday") return `Turn this photo into a warm holiday scene${d ? ": " + d : " (for example a Christmas card with soft snow, lights and a small festive border)"}. Add the seasonal setting, decorations and lighting around the people, and leave a calm clear area where a greeting could be written. ${KEEP} ${NEVER}`;
  if (mode === "special") {
    if (!d) throw new Error("Tell me the special day (for example: Mom's 60th birthday, our wedding anniversary, a graduation).");
    return `Turn this photo into a celebration picture for this special day: ${d}. Add tasteful decorations, colours and lighting that fit the occasion around the people, and leave a calm clear area where a message could be written. ${KEEP} ${NEVER}`;
  }
  if (mode === "background") {
    if (!d) throw new Error("Tell me the new background (for example: plain white, a soft blue studio, a sunny beach, or: remove the background and make it plain white).");
    return `Change only the background of this photo. New background: ${d}. Cut the person or main subject out cleanly, including hair and fine edges, with no halo, fringe or leftover pieces of the old background, then place them on the new background with matching light, shadow and perspective so it looks natural. If the owner asked to "remove" the background without naming a scene, use a plain, clean white background. Do not change the person or main subject. ${KEEP} ${NEVER}`;
  }
  if (mode === "create") {
    if (!d) throw new Error("Describe the picture you want (for example: a cozy coffee shop at sunrise, watercolor style).");
    return `Create one original, high-quality picture of: ${d}. Make it look polished and well composed, in the style asked for (photo-like, illustration, watercolor, abstract and so on). Never show a real, identifiable person or public figure, a company logo or brand, or a copyrighted character; invent original people and designs instead. Never copy a real person's face, and never make an ID, passport, licence, certificate or other legal document, or a fake receipt or record. Nothing sexual, violent, hateful or frightening. Add written words only if the description asks for them, spelled exactly as given.`;
  }
  if (mode === "bgphoto") return `You get two pictures. Change only the background of the FIRST picture: cut the person or main subject out cleanly, including hair and fine edges, with no halo or leftover pieces of the old background, and place them on the SECOND picture, used as the new background, with matching light, shadow, scale and perspective so it looks like one real photo.${d ? " Extra wish: " + d + "." : ""} ${KEEP} ${NEVER}`;
  throw new Error("Unknown picture job.");
}

export function checkImage(img) {
  const mime = String((img && img.mime) || "").toLowerCase();
  const data = String((img && img.data) || "").replace(/^data:[^;]+;base64,/, "");
  if (!MIMES.includes(mime)) throw new Error("Send a JPG, PNG or WebP picture.");
  if (!/^[A-Za-z0-9+/=]+$/.test(data) || data.length < 100) throw new Error("That picture did not upload properly.");
  if (Math.floor(data.length * 3 / 4) > MAX_BYTES) throw new Error("That picture is too big (4 MB at most). Make it smaller and try again.");
  return { mime, data };
}

// Dec 26 2026: Google retired gemini-2.5-flash-image-preview (Jan 15 2026) and calls 2.5 Flash Image legacy (shutdown no earlier
// than Mar 15 2027); Tania saw "not available" on Create. Try the current Nano Banana models first, keep 2.5 last as a fallback.
// Source: ai.google.dev/gemini-api/docs/deprecations and /generate-content/image-generation.
export const IMAGE_MODELS = ["gemini-3.1-flash-image", "gemini-nano-banana-2.1", "gemini-3.1-flash-lite-image", "gemini-2.5-flash-image", "gemini-3-pro-image"];

export async function geminiEditImage(img, prompt, fetchImpl = fetch, key = process.env.GEMINI_API_KEY, extra = null) {
  if (!key) throw new Error("GEMINI_API_KEY is missing in Netlify (webswan-billing).");
  const models = [process.env.GEMINI_IMAGE_MODEL, ...IMAGE_MODELS].filter((m, i, a) => m && a.indexOf(m) === i);
  let last = "";
  for (const m of models) for (const cfg of [{ responseModalities: ["IMAGE"] }, { responseModalities: ["TEXT", "IMAGE"] }]) {
    const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }].concat(img ? [{ inlineData: { mimeType: img.mime, data: img.data } }] : []).concat(extra ? [{ inlineData: { mimeType: extra.mime, data: extra.data } }] : []) }], generationConfig: cfg })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const er = `${m} ${r.status}: ${(j.error && j.error.message) || ""}`; if (r.status === 404) { if (!last) last = er; break; } last = er; continue; }
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const part = parts.find((p) => p.inlineData || p.inline_data);
    if (part) { const o = part.inlineData || part.inline_data; return { data: o.data, mime: o.mimeType || o.mime_type || "image/png" }; }
    const why = ((parts.find((p) => p.text) || {}).text || (j.promptFeedback && j.promptFeedback.blockReason) || "no picture came back");
    last = m + ": " + String(why).slice(0, 200);
  }
  console.log("photo-edit: every image model failed -- " + last.slice(0, 400));
  throw new Error("The picture editor could not make that edit: " + last.slice(0, 250));
}

// Firebase sign-in check that accepts either of Tania's two sign-in projects: the AI Office (webswan-gigoia-task) and
// Voice Studio / Video Maker (webswan-voice-studio). Only her two Google accounts pass.
const PROJECTS = ["webswan-gigoia-task", "webswan-voice-studio"];
// Dec 25 2026: Aleksander too, for Aleksandra's Smart edits in his own app (same daily cap).
const OWNERS = ["thewebswann@gmail.com", "taniadomingue373@gmail.com", "alekreid45@gmail.com"];
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let jwksCache = { keys: null, at: 0 };
const b64 = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
export async function verifyAnyOwner(token, fetchImpl = fetch) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("bad token");
  const header = b64(parts[0]), payload = b64(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("bad token header");
  if (!jwksCache.keys || Date.now() - jwksCache.at > 3600e3) {
    const r = await fetchImpl(JWKS_URL); if (!r.ok) throw new Error("cannot load Google keys");
    jwksCache = { keys: (await r.json()).keys, at: Date.now() };
  }
  const jwk = jwksCache.keys.find((k) => k.kid === header.kid); if (!jwk) throw new Error("unknown key");
  if (!crypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"))) throw new Error("bad signature");
  const now = Math.floor(Date.now() / 1000);
  if (!PROJECTS.some((p) => payload.aud === p && payload.iss === "https://securetoken.google.com/" + p)) throw new Error("wrong project");
  if (!(payload.exp > now) || !payload.email_verified) throw new Error("expired");
  const email = String(payload.email || "").toLowerCase();
  if (!OWNERS.includes(email)) throw new Error("not owner");
  return email;
}
