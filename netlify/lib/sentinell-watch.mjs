// Tania, Dec 10 2026: "a notification when someone is working with Sentinel ... I don't want to be embarrassed."
// Drops a short note into Dispatch's chat (the same chat WorkPilot polls to light his green dot) when a visitor starts a
// Sentinell chat, when Sentinell could not answer, and when a visitor finishes. The note carries NO name, phone, email or
// message text: only what happened and when. Pure: storage is passed in, so it is testable without Netlify.
export const WATCH_KIND = "sentinell-watch";
const MERGE_MS = 5 * 60e3; // events within 5 minutes share one note (it is updated, and the dot lights again)
const timeLabel = (ms) => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }) + " PT";

export function watchText(ev, now) {
  const t = timeLabel(now);
  if (ev === "start") return "🟢 Sentinell: a visitor just started a design chat (" + t + "). Watching it.";
  if (ev === "fail") return "⚠️ Sentinell could not answer a visitor at " + t + " (the AI did not respond). Check Sentinell now.";
  if (ev === "done") return "✅ Sentinell: a visitor finished the design chat and the lead was queued (" + t + ").";
  return "";
}

// Returns the new chat array (kept to 500, like game-tracker). A failure note is never merged into a plain "start" note.
export function upsertWatch(chat, ev, now, newId) {
  const text = watchText(ev, now);
  if (!text) return Array.isArray(chat) ? chat : [];
  const h = Array.isArray(chat) ? chat.slice() : [];
  const i = h.length - 1, last = i >= 0 ? h[i] : null;
  if (ev === "start" && last && last.kind === WATCH_KIND && last.ev === "start" && now - Date.parse(last.at || 0) < MERGE_MS) {
    h[i] = Object.assign({}, last, { id: newId, at: new Date(now).toISOString(), text: "🟢 Sentinell: another visitor started a design chat (" + timeLabel(now) + "). Watching it.", count: (last.count || 1) + 1 });
  } else {
    h.push({ id: newId, at: new Date(now).toISOString(), role: "assistant", kind: WATCH_KIND, from: "sentinell", ev, text });
  }
  return h.slice(-500);
}
