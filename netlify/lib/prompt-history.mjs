// Tania, Dec 5 2026: "Build the validation, drift detection, version comparison, and rollback protections."
// prompt-safeguards.mjs covers validation (char caps) and prompt-drift.mjs covers drift detection (live vs
// source). This file is the remaining two: a short rolling history of each agent's last verified-good prompts
// (so a bad sync can be rolled back to a known-good one), and a plain-language diff between any two versions.
// Storage only -- never touches live Cartesia itself; writing the rollback candidate back to Cartesia is a
// separate, deliberate action, never automatic.
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

export const MAX_VERSIONS = 5;

// CSO directive, Dec 6 2026: "Preserve the last successfully verified version, timestamp and fingerprint." A
// short, stable content hash -- cheap to compare, cheap to log/display, never meant as a security primitive --
// so a status record or a Voice Studio banner can say "this is version abc123..." without quoting the whole
// prompt text. Pure function, no network/store calls.
export function fingerprintPrompt(text) {
  return createHash("sha256").update(String(text || ""), "utf8").digest("hex").slice(0, 12);
}

// Appends a new verified version for this agent, deduped against the most recent one. Best-effort: a storage
// failure here must never block or fail the sync itself.
export async function recordPromptVersion(agentKey, text, meta = {}) {
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    const all = (await s.get("prompt-version-history", { type: "json" }).catch(() => null)) || {};
    const hist = all[agentKey] || [];
    const last = hist[hist.length - 1];
    if (last && last.text === text) return { recorded: false, reason: "identical to last recorded version" };
    hist.push({ at: new Date().toISOString(), text, length: String(text || "").length, fingerprint: fingerprintPrompt(text), ...meta });
    while (hist.length > MAX_VERSIONS) hist.shift();
    all[agentKey] = hist;
    await s.setJSON("prompt-version-history", all);
    return { recorded: true, versionCount: hist.length };
  } catch (e) {
    return { recorded: false, reason: "store error: " + String((e && e.message) || e) };
  }
}

// The most recent version actually CONFIRMED live (meta.verified === true) -- distinct from the most recent
// entry in history, which may be an attempted sync that turned out DRIFTED or UNVERIFIED. This is what a
// rollback should target by default, and what "last successfully verified version, timestamp and fingerprint"
// means operationally: the newest entry we actually know matches what's live.
export async function getLastVerifiedVersion(agentKey) {
  const hist = await getPromptVersionHistory(agentKey);
  for (let i = hist.length - 1; i >= 0; i--) if (hist[i] && hist[i].verified === true) return hist[i];
  return null;
}

export async function getPromptVersionHistory(agentKey) {
  try {
    const s = getStore({ name: "voice-studio", consistency: "strong" });
    const all = (await s.get("prompt-version-history", { type: "json" }).catch(() => null)) || {};
    return all[agentKey] || [];
  } catch (e) {
    return [];
  }
}

// Plain-language comparison between two prompt texts -- used both for "what changed" reporting and as the
// basis for deciding whether a rollback candidate is actually different from what's live now.
export function diffVersions(oldText, newText) {
  const a = String(oldText || ""), b = String(newText || "");
  return { oldLength: a.length, newLength: b.length, delta: b.length - a.length, identical: a === b };
}

// The version `stepsBack` before the most recent one (1 = the one right before the current/latest), or null
// if there isn't one that far back yet. This is a READ -- actually rolling back means taking this text and
// running it through the normal, validated write path, never writing it to Cartesia directly from here.
export async function rollbackCandidate(agentKey, stepsBack = 1) {
  const hist = await getPromptVersionHistory(agentKey);
  const idx = hist.length - 1 - stepsBack;
  return idx >= 0 ? hist[idx] : null;
}
