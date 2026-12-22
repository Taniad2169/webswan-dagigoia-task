// Tania, Dec 5 2026: internal engineering safeguards for every agent's assembled Cartesia prompt.
// She picked 24,000 characters as our own internal working target -- 6,000 characters of headroom under
// Cartesia's documented 30,000-character hard limit. This is OUR engineering target, not a separate Cartesia
// requirement: crossing it is a warning (still allowed to save), crossing the real 30,000 hard cap is always
// a hard refusal. We never silently truncate mandatory dialogue to make a prompt fit -- if it's over the hard
// cap, the write is refused outright and whatever was last verified-good stays live untouched.
import { getStore } from "@netlify/blobs";
import { addMessages } from "./team.mjs";

export const PERMANENT_CHAR_TARGET = 24000;
export const PERMANENT_CHAR_HARD_CAP = 30000;

// CSO directive, Dec 6 2026, her exact words: "Save does not mean synchronized. Synchronized does not mean
// verified. Verified does not mean production." Four distinct, named engineering states for any agent prompt
// change, so a status string like "updated" is never read as more than it actually is:
//   SAVED     -- written to this codebase's own source (call-scripts.mjs / phone-rules.mjs). Nothing live yet.
//   SYNCED    -- a PATCH to Cartesia's API returned 200 OK. Cartesia accepted the write; that is all this means.
//   VERIFIED  -- a follow-up GET of the same agent came back and its instructions text matches byte-for-byte
//               what we meant to send. This is the only state that means the write actually stuck.
//   LIVE      -- a real call was placed/reviewed against this exact version and it behaved as expected. Never
//               inferred automatically; only a human (or a reviewed call transcript) can promote something here.
//
// CSO directive, Dec 6 2026 master remediation, item #2/#6 ("Refused, failed and drift-detected should be
// separately identifiable error conditions"): a single REFUSED value used to stand for three genuinely different
// failures in rachel-after-call.mjs's syncScript() -- a deliberate hard-cap refusal (we never even tried to
// write), a Cartesia API/network failure (we tried and the PATCH itself errored), and a silent post-write
// mismatch (Cartesia returned 200 OK but the read-back text doesn't match what we sent) -- distinguishable only
// by parsing the free-text `reason` string. They are now three separate state values. Every "is this a problem"
// check in this file already keys off `ok === false` (never `state === SYNC_STATE.REFUSED` alone), so splitting
// REFUSED into three does not change when Mariska gets notified -- only what she's told went wrong:
//   REFUSED   -- the assembled prompt exceeded Cartesia's hard cap; we refused to even attempt the write.
//   FAILED    -- we attempted the write (or the read before it) and Cartesia's API itself errored.
//   DRIFTED   -- Cartesia accepted the write (200 OK) but a follow-up read does not match what was sent.
//
// CSO directive, Dec 6 2026 (her exact words): "I'm adding the fourth error classification, Unverified, because
// an inability to retrieve the live instructions is different from confirming that those instructions are
// incorrect." DRIFTED means we successfully read the live instructions back and they do NOT match; UNVERIFIED
// means the read-back itself could not be completed (the verification GET failed or errored) -- the write may
// have succeeded, we simply can't confirm it either way. Conflating the two would report a confirmed mismatch
// when all we actually know is that we couldn't check.
//   UNVERIFIED -- the write may have succeeded, but the provider's instructions could not be retrieved to confirm it.
export const SYNC_STATE = { SAVED: "saved", SYNCED: "synced", VERIFIED: "verified", LIVE: "live", REFUSED: "refused", FAILED: "failed", DRIFTED: "drift-detected", UNVERIFIED: "unverified" };

// True for every state that represents an unresolved problem (used instead of hand-rolling `state ===
// SYNC_STATE.REFUSED` in each caller, which would silently miss FAILED/DRIFTED/UNVERIFIED). `ok === false` on
// the result is still checked by callers too, for a result object that carries no `state` at all.
export function isProblemState(state) {
  return state === SYNC_STATE.REFUSED || state === SYNC_STATE.FAILED || state === SYNC_STATE.DRIFTED || state === SYNC_STATE.UNVERIFIED;
}

// CSO directive, Dec 6 2026: "Each error condition must include... recommended corrective action." One sentence
// of guidance per state, meant for a human reading Voice Studio's error banner or Mariska's notification --
// never used to drive any automatic remediation.
export function correctiveAction(state) {
  switch (state) {
    case SYNC_STATE.REFUSED: return "Trim the agent's HOW/SCRIPT/REBUTTALS source in call-scripts.mjs until the assembled prompt is back under the hard cap, then resync.";
    case SYNC_STATE.FAILED: return "Check Cartesia's API status and the CARTESIA_API_KEY credential, then retry the sync -- no local content changed.";
    case SYNC_STATE.DRIFTED: return "Re-run the sync; if it drifts again, read the live agent directly and compare against the authoritative source by hand before trusting either.";
    case SYNC_STATE.UNVERIFIED: return "Re-run the verification read on its own; if it keeps failing, check Cartesia's API reachability before assuming the write didn't take.";
    default: return "";
  }
}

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
// report, Voice Studio's own banner, or a future alert can all read this same record. Never throws -- recording
// a status must never be the reason an actual sync decision fails.
//
// CSO directive, Dec 6 2026, item #3 ("eliminate silent synchronization failures"): a REFUSED or UNVERIFIED
// result must (a) never be silently swallowed the way a plain status string in a function log always was, and
// (b) never spam the same unresolved problem on every 10-minute run. This function now does both: it compares
// against the PREVIOUS recorded state for this agent, and returns whether this is a NEW or CHANGED problem (the
// caller -- syncScript() -- uses that to decide whether to actually notify Mariska, so an unresolved failure is
// reported once, not every cycle, and a recovery is reported once too).
// CSO directive, Dec 6 2026: "Each error condition must include the affected agent, timestamp, reason, attempted
// prompt size, relevant provider response and recommended corrective action... When the issue is resolved, clear
// the active error while preserving its historical record." `recordPromptCheck` still maintains the single
// "active status" record per agent (the current source of truth Voice Studio's banner and the Mariska-dedup
// logic both read), but a problem entry -- the first time it appears, or whenever it changes in kind -- is now
// ALSO appended to a separate, append-only error-history store that a resolved error never erases.
const MAX_ERROR_HISTORY = 30;
export async function recordPromptCheck(agentKey, result) {
  const entry = { agent: agentKey, promptSize: result.length, ...result, at: new Date().toISOString() };
  if (isProblemState(entry.state) && !entry.correctiveAction) entry.correctiveAction = correctiveAction(entry.state);
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    const all = (await s.get("prompt-safeguard-status", { type: "json" }).catch(() => null)) || {};
    const prev = all[agentKey] || null;
    // "Changed" = the problem is new, got worse/better in kind, or just resolved -- not merely "still refused
    // by the same number of characters as ten minutes ago".
    const prevProblem = prev ? (isProblemState(prev.state) || prev.ok === false) : false;
    const nowProblem = isProblemState(entry.state) || entry.ok === false;
    const changed = prevProblem !== nowProblem || (prev && prev.reason !== entry.reason);
    entry.changed = !!changed;
    entry.previouslyOk = prev ? prev.ok !== false : null;
    all[agentKey] = entry;
    await s.setJSON("prompt-safeguard-status", all);
    if (nowProblem && changed) {
      const histAll = (await s.get("prompt-safeguard-error-history", { type: "json" }).catch(() => null)) || {};
      const hist = (histAll[agentKey] || []).concat([entry]).slice(-MAX_ERROR_HISTORY);
      histAll[agentKey] = hist;
      await s.setJSON("prompt-safeguard-error-history", histAll);
    }
  } catch (e) { /* best-effort only */ }
  return entry;
}

export async function readPromptCheckStatus() {
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    return (await s.get("prompt-safeguard-status", { type: "json" }).catch(() => null)) || {};
  } catch (e) { return {}; }
}

// The historical record Gibbs's directive asks to preserve even after the active error clears -- `readPrompt
// CheckStatus()` above only ever shows the CURRENT state (ok again, once resolved); this is the append-only
// timeline of every distinct problem this agent has had, newest last, capped per agent so it can't grow forever.
export async function readPromptErrorHistory(agentKey) {
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    const all = (await s.get("prompt-safeguard-error-history", { type: "json" }).catch(() => null)) || {};
    return agentKey ? (all[agentKey] || []) : all;
  } catch (e) { return agentKey ? [] : {}; }
}

// CSO directive, Dec 6 2026 final deployment memo, item #1 ("Display... PRODUCTION-APPROVED" as a lifecycle
// state, and "Production approval must remain independent of technical synchronization health"): nothing in
// this file ever set a prompt to SYNC_STATE.LIVE automatically, by design -- that state is a human judgment,
// never inferred from an HTTP response. This is the actual mechanism for that human judgment: a separate,
// durable per-agent flag the CEO sets deliberately in Voice Studio, that technical health (VERIFIED/REFUSED/
// FAILED/DRIFTED/UNVERIFIED) never flips on its own. An agent can be technically VERIFIED and still not
// production-approved (code is right, nobody's live-tested it yet); an agent can keep its PRODUCTION-APPROVED
// flag through a later technical hiccup, because approval is a statement about a reviewed version, not a
// promise that every subsequent sync will go perfectly -- Voice Studio's panel shows both side by side rather
// than collapsing them into one status, exactly so that distinction stays visible.
export async function setProductionApproval(agentKey, approved, by, note) {
  const entry = { approved: !!approved, by: String(by || "").slice(0, 200) || "unspecified", note: String(note || "").slice(0, 500), at: new Date().toISOString() };
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    const all = (await s.get("prompt-production-approval", { type: "json" }).catch(() => null)) || {};
    all[agentKey] = entry;
    await s.setJSON("prompt-production-approval", all);
  } catch (e) { return { ok: false, error: "store error: " + String((e && e.message) || e) }; }
  return { ok: true, entry };
}

export async function getProductionApprovals() {
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    return (await s.get("prompt-production-approval", { type: "json" }).catch(() => null)) || {};
  } catch (e) { return {}; }
}

// The actual "make the failure visible" half of item #3. Only fires when recordPromptCheck says this agent's
// problem state just changed (new failure, or just recovered) -- never on every unchanged 10-minute retry.
// Best-effort, same as every other notification path in this codebase: never throws, never blocks the sync.
export async function notifySyncProblemChange(agentKey, entry) {
  if (!entry || !entry.changed) return;
  try {
    const isProblem = isProblemState(entry.state) || entry.ok === false;
    const action = entry.correctiveAction || (entry.state ? correctiveAction(entry.state) : "");
    // Tania, Dec 21 2026 ("why mariska keeps sending me this"): a recovery is not news. It is already in the sync history
    // (recordPromptCheck), so only a real problem reaches Mariska; the "recovered" notes only filled her chat and her notification dot.
    if (!isProblem) return;
    const text = `⚠️ Prompt sync ${(entry.state || "FAILED").toUpperCase()} for "${agentKey}": ${entry.reason || "refused"} (attempted ${entry.length || entry.promptSize || "?"} chars; last verified-good version is still live, untouched).${action ? " Recommended: " + action : ""} This will keep failing silently every 10 minutes until it's fixed -- flagging once now, not again until it changes.`;
    await addMessages("mariska", [{ role: "user", kind: "handoff", from: "voice-sync", text }]);
  } catch (e) { /* best-effort only */ }
}
