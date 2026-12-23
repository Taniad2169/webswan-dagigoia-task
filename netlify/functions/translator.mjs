// Translator prototype API (Dec 23 2026). Owner sign-in only while it is a prototype: Tania's Google sign-in.
// Actions: translate (text in, translation out), speak (Cartesia voice, optional), usage (counters), session_end (seconds used).
// Nothing anyone says is saved here. Only counters are kept, so the 30-day pilot can see real minutes and real cost.
import { getStore } from "@netlify/blobs";
import { verifyOwner, reply, cors } from "../lib/auth.mjs";
import { askAI } from "../lib/team.mjs";
import { LANGS, PROVIDERS, normalizeProvider, validPair, normalizeLang, cleanText, buildSystem, addUsage, summarizeUsage, dayKey } from "../lib/translator-core.mjs";

const store = () => getStore({ name: "translator", consistency: "strong" });
const CARTESIA = "https://api.cartesia.ai", CARTESIA_VERSION = "2026-03-01";
const voiceFor = (lang) => process.env["TRANSLATOR_VOICE_" + lang.toUpperCase()] || "";

async function bump(ev, provider) {
  try {
    const s = store(), day = "usage:" + dayKey(), all = "usage:total", pk = provider ? "usage:ai:" + provider : "";
    const [d, t, pv] = await Promise.all([s.get(day, { type: "json" }), s.get(all, { type: "json" }), pk ? s.get(pk, { type: "json" }) : null]);
    await Promise.all([s.setJSON(day, addUsage(d, ev)), s.setJSON(all, addUsage(t, ev)), pk ? s.setJSON(pk, addUsage(pv, ev)) : null]);
  } catch (e) { console.log("translator usage skipped:", String(e && e.message || e).slice(0, 100)); }
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "POST only" }, origin);
  try { await verifyOwner(req); } catch { return reply(401, { error: "Please sign in with your WebSwan Google account." }, origin); }
  let b = {}; try { b = await req.json(); } catch {}

  if (b.action === "translate") {
    const from = normalizeLang(b.from), to = normalizeLang(b.to), text = cleanText(b.text);
    if (!validPair(from, to)) return reply(400, { error: "Pick English and either Spanish or Portuguese." }, origin);
    if (!text) return reply(400, { error: "Nothing to translate." }, origin);
    const want = normalizeProvider(b.provider), t0 = Date.now();
    try {
      const r = await askAI(PROVIDERS[want], buildSystem(from, to), [{ role: "user", content: text }], 600);
      const used = r && r.provider === "deepseek" ? "deepseek" : "claude"; // what actually answered
      const out = cleanText(r && r.text);
      if (!out) return reply(502, { error: "The translator returned nothing. Please say it again." }, origin);
      const ms = Date.now() - t0;
      await bump({ turns: 1, charsIn: text.length, charsOut: out.length, ms }, used);
      return reply(200, { ok: true, text: out, ms, ai: used }, origin);
    } catch (e) { return reply(502, { error: "The translator could not answer just now. Please try again." }, origin); }
  }

  if (b.action === "speak") {
    const lang = normalizeLang(b.lang), text = cleanText(b.text);
    if (!lang || !text) return reply(400, { error: "Missing text or language." }, origin);
    const voice = voiceFor(lang);
    if (!process.env.CARTESIA_API_KEY || !voice) return reply(503, { error: "No cloud voice is set for this language yet. The browser voice will be used." }, origin);
    const r = await fetch(CARTESIA + "/tts/bytes", { method: "POST", headers: { Authorization: "Bearer " + process.env.CARTESIA_API_KEY, "Cartesia-Version": CARTESIA_VERSION, "Content-Type": "application/json" },
      body: JSON.stringify({ model_id: "sonic-latest", transcript: text, voice: { mode: "id", id: voice }, output_format: { container: "wav", encoding: "pcm_s16le", sample_rate: 24000 }, language: LANGS[lang].locale }) });
    if (!r.ok) return reply(502, { error: "The cloud voice did not answer (" + r.status + ")." }, origin);
    await bump({ ttsChars: text.length });
    return reply(200, { wav_base64: Buffer.from(await r.arrayBuffer()).toString("base64") }, origin);
  }

  if (b.action === "session_end") {
    const seconds = Math.max(0, Math.min(Number(b.seconds) || 0, 4 * 3600));
    await bump({ seconds, sessions: 1 });
    return reply(200, { ok: true }, origin);
  }

  if (b.action === "usage") {
    const s = store();
    const [d, t] = await Promise.all([s.get("usage:" + dayKey(), { type: "json" }), s.get("usage:total", { type: "json" })]);
    const [c, k] = await Promise.all([s.get("usage:ai:claude", { type: "json" }), s.get("usage:ai:deepseek", { type: "json" })]);
    return reply(200, { ok: true, today: summarizeUsage(d), total: summarizeUsage(t), byAI: { claude: summarizeUsage(c), deepseek: summarizeUsage(k) } }, origin);
  }

  return reply(400, { error: "Unknown action." }, origin);
};
