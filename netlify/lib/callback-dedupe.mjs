// Pure helpers that stop the callback calendar from dialing the same number twice (Dec 7 2026: Jenna called
// 3157350131 twice back to back). Used by alek-callbacks.mjs, jonathan-after-call.mjs and voice-calls.mjs
// (workpilot_call). No Netlify imports so they are unit-testable.

export const e164 = (p) => { let d = String(p || "").replace(/\D/g, ""); if (d.length === 10) d = "1" + d; return /^1[2-9]\d{2}[2-9]\d{6}$/.test(d) ? "+" + d : ""; };

// Same day key voice-calls.mjs `start` and voice-autodial.mjs use for their "dialed-<day>" list (New York calendar day).
export const dayKeyNY = (d = new Date()) => new Date(d).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
export const dialedKey = (d) => "dialed-" + dayKeyNY(d);
// The dialed-<day> list holds plain E.164 numbers (written by `start` and the auto-dialer). The callback calendar also
// writes an agent-scoped marker so it only blocks a second call by the SAME agent to that number.
export const dialedMarker = (agent, to) => "cb:" + String(agent || "") + ":" + String(to || "");

const ACTIVE = new Set(["scheduled", "dialing"]);

// workpilot_call: is there already a pending callback for this phone + agent?
export function findActiveCallback(list, agent, phone) {
  const to = e164(phone);
  if (!to) return null;
  return (list || []).find((c) => c && c.agent === agent && ACTIVE.has(c.status) && e164(c.phone) === to) || null;
}

// Due entries -> first entry per agent+number (oldest callAt wins); the rest are duplicates to be marked skipped.
export function dedupeDueByPhone(entries) {
  const sorted = (entries || []).slice().sort((a, b) => Date.parse(a.callAt || 0) - Date.parse(b.callAt || 0));
  const seen = new Map(), keep = [], dups = [];
  for (const c of sorted) {
    const k = c.agent + "|" + (e164(c.phone) || c.phone);
    if (seen.has(k)) dups.push({ entry: c, dupOf: seen.get(k) });
    else { seen.set(k, c); keep.push(c); }
  }
  return { keep, dups };
}

// Already dialed today by this agent?  "go" | "dup" (a sibling entry was already called/dialing today: this one is a
// duplicate, skip it) | "wait" (marker came from elsewhere: leave it scheduled, it retries tomorrow).
export function dialedTodayDecision({ entry, list, dialed, now = new Date(), force = false }) {
  if (force || entry.force === true) return "go";
  const to = e164(entry.phone);
  if (!to) return "go";
  // Dec 7 2026: the plain number marker (written by the autodialer, a manual start, or any callback) also counts: Jenna's autodial at 7:05
  // followed by her callback for the same number used to go through because only the agent-scoped marker was checked.
  if (!(dialed || []).includes(dialedMarker(entry.agent, to)) && !(entry.agent === "jenna" && (dialed || []).includes(to))) return "go"; // Jenna only: Jonathan's booked compliance callbacks must still go after a cold call
  const day = dayKeyNY(now);
  const sibling = (list || []).some((c) => c && c.id !== entry.id && c.agent === entry.agent && e164(c.phone) === to && (c.status === "called" || c.status === "dialing") && dayKeyNY(c.calledAt || c.dialingAt || 0) === day);
  return sibling ? "dup" : "wait";
}

// Claim an entry before the Cartesia POST: only a still-"scheduled" entry in the FRESH list can be claimed.
export function claimEntry(freshList, id, nowIso) {
  const list = (freshList || []).slice();
  const i = list.findIndex((c) => c && c.id === id);
  if (i < 0 || list[i].status !== "scheduled") return { claimed: false, list };
  list[i] = Object.assign({}, list[i], { status: "dialing", dialingAt: nowIso });
  return { claimed: true, list };
}

// Apply this run's patches (id -> changed fields) onto a freshly re-read list instead of overwriting it. Entries added
// or changed by someone else in the meantime survive. A patch never un-does a terminal state another writer set
// ("called"/"skipped") unless it is itself setting a terminal state from our own "dialing" claim.
export function mergePatchesById(freshList, patches) {
  const entries = patches instanceof Map ? [...patches.entries()] : Object.entries(patches || {});
  const byId = new Map(entries);
  return (freshList || []).map((c) => {
    const p = c && byId.get(c.id);
    if (!p) return c;
    if (p.status === "scheduled" && c.status && c.status !== "scheduled") { const { status, ...rest } = p; return Object.assign({}, c, rest); } // never resurrect a scheduled entry
    // Dec 7 2026: a stale "skipped"/"error" patch must not erase a fresh "dialing"/"called" another writer just set
    if ((c.status === "called" || c.status === "dialing") && (p.status === "skipped" || p.status === "error")) { const { status, ...rest } = p; return Object.assign({}, c, rest); }
    return Object.assign({}, c, p);
  });
}
