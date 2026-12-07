// Tania/CEO, Dec 6 2026: canonical, tested copy of the two pure pieces of the Practice Call roster fix in
// voice-studio/index.html (agentKeyOf / collapseDuplicateAgents). Voice Studio's main script is a classic
// (non-module) inline script for historical reasons, so it can't import this file directly in the browser --
// but the logic here is transcribed verbatim into index.html, and this module is what npm test actually runs
// against. If you change the dedupe/role-key behavior, change it in BOTH places and keep them identical;
// agent-roster.test.mjs is what proves the algorithm itself is correct.
//
// Root cause this fixes: the Practice Call picker showed ~10-12 duplicate "Jenna" rows because the old
// top-up (ensureJenna()) only checked the in-memory agent list for a name match, which can run before a slow
// cloud pull() has finished merging in whatever was already saved -- seeding a brand-new "Jenna" card with its
// own id on a fresh browser profile, which then became a second, permanently separate Firestore doc (sync is
// id-keyed, not name-keyed, so two different-id "Jenna" docs never collapse on their own). Compounded across
// several signed-in Chrome profiles for weeks. collapseDuplicateAgents() collapses exact full-name duplicates
// (case/whitespace-insensitive) down to one survivor and repoints any campaign reference -- but is
// deliberately keyed on the FULL name, never just the first word, so it can never merge two genuinely
// different configurations that happen to share a first name (e.g. "Rebecca", the outbound campaign caller,
// vs "Rebecca (Inbound)", her separate inbound Cartesia agent/brain -- "rebeccain" in voice-calls.mjs).

// The agent's own real backend key, when it's not just the first word of their display name (e.g. "Rebecca
// (Inbound)" must route to "rebeccain", not "rebecca"). Falls back to the old first-word behavior for every
// agent that has no explicit agentKey, so nothing already working changes.
export function agentKeyOf(agent) {
  if (agent && agent.agentKey) return String(agent.agentKey);
  const name = (agent && agent.name) || agent || "";
  return String(name).trim().split(/\s+/)[0].toLowerCase();
}

// agents: array of { id, name, fromBrain?, script? }. campaigns: array of { agentId, ... } (mutated in place,
// same object references returned, to mirror how the real state.campaigns array is mutated by the in-page
// version). Returns { agents: <deduped array>, removed: <count> }.
export function collapseDuplicateAgents(agents, campaigns = []) {
  if (!Array.isArray(agents)) return { agents: [], removed: 0 };
  const groups = new Map();
  agents.forEach((a) => {
    const k = String((a && a.name) || "").trim().toLowerCase();
    if (!k) return;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  });
  let kept = agents.slice();
  let removed = 0;
  groups.forEach((list) => {
    if (list.length < 2) return;
    // Keep whichever looks most "real": loaded from the Brain, else the longest edited script, else the first (oldest).
    const survivor = list.slice().sort((a, b) => (b.fromBrain ? 1 : 0) - (a.fromBrain ? 1 : 0) || String(b.script || "").length - String(a.script || "").length)[0];
    const losers = new Set(list.filter((a) => a !== survivor).map((a) => a.id));
    campaigns.forEach((c) => { if (losers.has(c.agentId)) c.agentId = survivor.id; });
    kept = kept.filter((a) => !losers.has(a.id));
    removed += losers.size;
  });
  return { agents: kept, removed };
}
