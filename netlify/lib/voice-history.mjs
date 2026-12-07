// Tania/CSO, Dec 6 2026: "Preserve the original voice ID for rollback" and "ensure the new voice selection
// persists through subsequent brain synchronization cycles" -- raised while she gets ready to audition new
// Spanish/Mexican-accented candidates for George through the Brain Room voice picker (voice-studio/index.html).
//
// PERSISTENCE: already true without any change here. Every brain-sync write path (agent_rebuild_from_source
// and the scheduled restructure() in rachel-after-call.mjs) PATCHes Cartesia with only
// `{ config: { instructions: ... } }` -- it never sends an `audio` key at all, so it cannot overwrite
// voice_id. Confirmed by the fact that agents have run distinct, non-default voices through many of these
// instructions-only syncs already (see the "Each agent has her/his own voice" dup-check in the preflight
// action) without ever reverting. A chosen voice is safe through any number of future brain syncs.
//
// ROLLBACK: this was a real gap -- the existing agent_voice action (voice-calls.mjs) overwrote voice_id with
// no record of what it had been. This file gives it the same short rolling-history treatment Dec 5 2026 gave
// prompts (prompt-history.mjs): record the voice that's about to be replaced, before replacing it, so there's
// always a real "go back to what George sounded like before tonight" option -- never a guess, never a re-dial
// into Cartesia's catalog to re-find it.
import { getStore } from "@netlify/blobs";

export const MAX_VOICE_VERSIONS = 10;

// Call BEFORE applying a new voice_id. Records the voice that's about to be overwritten (the "original" from
// that change's point of view). Best-effort: a storage failure here must never block the voice change itself.
export async function recordVoiceVersion(agentKey, voiceId, meta = {}) {
  try {
    const id = String(voiceId || "");
    if (!id) return { recorded: false, reason: "no prior voiceId to record (agent had none set)" };
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    const all = (await s.get("voice-version-history", { type: "json" }).catch(() => null)) || {};
    const hist = all[agentKey] || [];
    const last = hist[hist.length - 1];
    if (last && last.voiceId === id) return { recorded: false, reason: "identical to last recorded voice" };
    hist.push({ at: new Date().toISOString(), voiceId: id, ...meta });
    while (hist.length > MAX_VOICE_VERSIONS) hist.shift();
    all[agentKey] = hist;
    await s.setJSON("voice-version-history", all);
    return { recorded: true, versionCount: hist.length };
  } catch (e) {
    return { recorded: false, reason: "store error: " + String((e && e.message) || e) };
  }
}

export async function getVoiceVersionHistory(agentKey) {
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    const all = (await s.get("voice-version-history", { type: "json" }).catch(() => null)) || {};
    return all[agentKey] || [];
  } catch (e) {
    return [];
  }
}

// The voice that was live immediately before the most recent change -- what "Undo" should reapply.
export async function getPreviousVoiceVersion(agentKey) {
  const hist = await getVoiceVersionHistory(agentKey);
  return hist.length ? hist[hist.length - 1] : null;
}

// The very first voice ever recorded for this agent in this history -- useful when Tania wants to get all
// the way back to "how George sounded before any of tonight's auditioning", not just undo one step.
export async function getOriginalVoiceVersion(agentKey) {
  const hist = await getVoiceVersionHistory(agentKey);
  return hist.length ? hist[0] : null;
}
