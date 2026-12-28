// Dec 27 2026 (Tania): a reusable per-agent "special instruction + timeframe" override, generalizing the
// pattern she already wanted for Jennifer -- a one-off note ("on vacation, back in 48 hours", "if Dr. X calls,
// tell them Y") that auto-expires on its own instead of her having to remember to go strip it back out later.
// Starts wired to Rachel's profile; the store and helpers below are agent-keyed so any other agent (Jenna,
// George, Rebecca, Jonathan...) can use the exact same mechanism later with zero new plumbing.
//
// How the expiry actually works, no new scheduled function needed: this never does its own date math inside
// the live prompt. getSpecialNote() below simply returns null once Date.now() is past expiresAt, so the very
// next time an agent's prompt is resynced (Rachel's already runs every 10 minutes on business days, see
// rachel-after-call.mjs), the expired note silently stops being included -- the existing sync cadence is the
// expiry mechanism, not a new cron Tania would have to be told the cost of (CLAUDE.md rule 4).
import { getStore } from "@netlify/blobs";

const store = () => getStore({ name: "special-notes", consistency: "strong" });

export const TIMEFRAMES = {
  "1h": 60 * 60e3,
  "10h": 10 * 60 * 60e3,
  "1d": 24 * 60 * 60e3,
  "2d": 48 * 60 * 60e3,
  "1w": 7 * 24 * 60 * 60e3,
};
export const TIMEFRAME_LABELS = { "1h": "1 hour", "10h": "10 hours", "1d": "1 day", "2d": "2 days", "1w": "1 week" };

async function readAll() {
  return (await store().get("notes", { type: "json" }).catch(() => null)) || {};
}

// Returns { text, expiresAt, setAt, timeframe } if the agent has a note that is still in effect, else null.
// Never mutates on read -- an expired note is just treated as absent; it is cleared for real the next time
// someone calls setSpecialNote/clearSpecialNote for that agent, so there's nothing to clean up on a schedule.
export async function getSpecialNote(agent) {
  const all = await readAll();
  const n = all[String(agent || "")];
  if (!n || !n.text || !n.expiresAt || Date.now() >= n.expiresAt) return null;
  return n;
}

export async function setSpecialNote(agent, text, timeframe) {
  const key = String(agent || "").trim();
  if (!key) throw new Error("agent required");
  const ms = TIMEFRAMES[timeframe];
  if (!ms) throw new Error("timeframe must be one of: " + Object.keys(TIMEFRAMES).join(", "));
  const clean = String(text || "").trim().slice(0, 500);
  if (!clean) throw new Error("text required");
  const all = await readAll();
  const entry = { text: clean, timeframe, setAt: Date.now(), expiresAt: Date.now() + ms };
  all[key] = entry;
  await store().setJSON("notes", all);
  return entry;
}

export async function clearSpecialNote(agent) {
  const key = String(agent || "").trim();
  const all = await readAll();
  if (key in all) { delete all[key]; await store().setJSON("notes", all); }
  return true;
}
