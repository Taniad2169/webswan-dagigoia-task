// Tania, Dec 5 2026: internal engineering safeguards for every agent's assembled Cartesia prompt.
// She picked 24,000 characters as our own internal working target -- 6,000 characters of headroom under
// Cartesia's documented 30,000-character hard limit. This is OUR engineering target, not a separate Cartesia
// requirement: crossing it is a warning (still allowed to save), crossing the real 30,000 hard cap is always
// a hard refusal. We never silently truncate mandatory dialogue to make a prompt fit -- if it's over the hard
// cap, the write is refused outright and whatever was last verified-good stays live untouched.
import { getStore } from "@netlify/blobs";

export const PERMANENT_CHAR_TARGET = 24000;
export const PERMANENT_CHAR_HARD_CAP = 30000;

// Validates the FULL assembled text that would actually be sent to Cartesia -- shared instructions, the
// managed HOW/SCRIPT/REBUTTALS blocks, any coaching overlay, everything -- not just one piece of it. Pure
// function, no network calls, safe to call from anywhere (a scheduled sync, a manual Voice Studio save, a
// drift check, or a test).
export function validateAssembledPrompt(text, opts = {}) {
  const agentKey = opts.agentKey || "";
  const hardCap = opts.hardCap || PERMANENT_CHAR_HARD_CAP;
  const target = opts.target || PERMANENT_CHAR_TARGET;
  const length = String(text || "").length;
  const overHardCap = length > hardCap;
  const overTarget = length > target;
  const reason = overHardCap
    ? `${length} chars exceeds the ${hardCap}-char Cartesia hard cap by ${length - hardCap} -- refusing to save; keeping the last verified working version live`
    : overTarget
      ? `${length} chars exceeds the ${target}-char internal target by ${length - target} (still under the ${hardCap} hard cap -- proceeding, but worth trimming)`
      : `${length} chars -- within the ${target}-char internal target`;
  return { agentKey, length, hardCap, target, overHardCap, overTarget, ok: !overHardCap, reason };
}

// "Notify the appropriate technical owner" (Tania, Dec 5 2026) -- there's no paging/alerting system here yet,
// so this writes a durable, inspectable status record per agent (same Blobs store every other sync status
// already uses) rather than only logging to a function invocation nobody reads. A drift-check tool, Mariska's
// report, or a future alert can all read this same record. Never throws -- recording a status must never be
// the reason an actual sync decision fails.
export async function recordPromptCheck(agentKey, result) {
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    const all = (await s.get("prompt-safeguard-status", { type: "json" }).catch(() => null)) || {};
    all[agentKey] = { ...result, at: new Date().toISOString() };
    await s.setJSON("prompt-safeguard-status", all);
  } catch (e) { /* best-effort only */ }
}

export async function readPromptCheckStatus() {
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    return (await s.get("prompt-safeguard-status", { type: "json" }).catch(() => null)) || {};
  } catch (e) { return {}; }
}
