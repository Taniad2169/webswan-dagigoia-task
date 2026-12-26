// Runway in the Video Maker (Tania, Dec 25 2026: "add Runway to our video maker too"). Pure helpers, no network, so they are testable.
// From Runway's developer docs (docs.dev.runwayml.com, read Dec 25 2026): base https://api.dev.runwayml.com, Bearer key, header
// X-Runway-Version: 2024-11-06, POST /v1/image_to_video and /v1/text_to_video return a task "id", GET /v1/tasks/:id returns "status"
// and an "output" array of video URLs that expire in 24-48 hours. Credits are $0.01 each.
// Models picked for cost: photo -> gen4_turbo (5 credits/s = $0.05/s); words only -> seedance2_5 at 720p (30 credits/s, 80-credit minimum).
// The Runway key lives only in Netlify (RUNWAYML_API_SECRET); nothing works until Tania adds it.

export const RUNWAY_BASE = "https://api.dev.runwayml.com";
export const RUNWAY_VERSION = "2024-11-06";

const MODELS = {
  image: { model: "gen4_turbo", path: "/v1/image_to_video", creditsPerSec: 5, minCredits: 0, ratios: { landscape: "1280:720", portrait: "720:1280", square: "960:960" } },
  text: { model: "seedance2_5", path: "/v1/text_to_video", creditsPerSec: 30, minCredits: 80, ratios: { landscape: "1280:720", portrait: "720:1280" } },
};
export const RUNWAY_SECONDS = [5, 10];

export function runwayEstimate(mode, secs) {
  const m = MODELS[mode]; if (!m) return 0;
  return Math.max(m.minCredits, m.creditsPerSec * secs) / 100; // dollars
}

// Builds the request for Runway. imageDataUri: "data:image/jpeg;base64,..." (only for mode "image").
export function buildRunwayRequest({ mode, prompt, shape, secs, imageDataUri }) {
  const m = MODELS[mode]; if (!m) throw new Error("Pick Animate my photo or Video from words.");
  const text = String(prompt || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!text) throw new Error(mode === "image" ? "Describe how the photo should move (for example: she smiles and waves, the camera slowly pushes in)." : "Describe the video you want.");
  const seconds = RUNWAY_SECONDS.includes(Number(secs)) ? Number(secs) : 5;
  const ratio = m.ratios[shape] || m.ratios.landscape;
  const body = { model: m.model, promptText: text, ratio, duration: seconds };
  if (mode === "image") {
    if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(imageDataUri || ""))) throw new Error("Add the photo first (JPG, PNG or WebP).");
    if (imageDataUri.length > 5 * 1024 * 1024) throw new Error("That photo is too big for Runway. Use a smaller one.");
    body.promptImage = imageDataUri;
  }
  return { path: m.path, body, estimate: runwayEstimate(mode, seconds) };
}

// Turns Runway's task answer into { state: "working" | "done" | "failed", url, error }.
export function readRunwayTask(t) {
  const st = String((t && t.status) || "").toUpperCase();
  if (st === "SUCCEEDED") { const url = Array.isArray(t.output) ? t.output[0] : ""; return url ? { state: "done", url } : { state: "failed", error: "Runway finished but sent no video." }; }
  if (st === "FAILED" || st === "CANCELLED" || st === "CANCELED") return { state: "failed", error: String(t.failure || t.failureCode || "Runway could not make that video.").slice(0, 300) };
  return { state: "working", step: st.toLowerCase() || "queued" };
}
