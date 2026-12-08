// Pure helpers for the AI-calls -> WorkPilot sync (netlify/functions/ai-calls-workpilot.mjs). Kept free of Netlify,
// Firestore and network imports so they can be unit-tested. Dec 7 2026.

export const d10 = (p) => String(p || "").replace(/\D/g, "").slice(-10);

// Tania's own phones: calls to/from these are synced but tagged test:"true" (they used to be dropped silently).
export const TEST_PHONES = new Set(["4156189200", "4158770687", "5166100203"]);
// The forwarded business line: an inbound Rachel / Rebecca call whose caller number is this one is tagged, never dropped.
export const FORWARDED_BUSINESS_LINE = "4158770687";

// One switch for the whole email -> lavender automation (backend half). Flip to false and no lavender tag is queued.
// OFF (Tania, Dec 7 2026): a call that captures an email is already dark green automatically (aiAuto in WorkPilot). Lavender means
// "Tania sent it to Sebastien" and is only ever set by her own button, so the sync must never queue or colour a lead lavender.
export const LAVENDER_AUTOMATION_ENABLED = false;

// Which kind of test call is this? "" = a real call.
export function testKind({ inbound, other }) {
  const n = d10(other);
  if (!n) return "";
  if (inbound && n === FORWARDED_BUSINESS_LINE) return "forwarded-business-line";
  if (TEST_PHONES.has(n)) return "test-call";
  return "";
}

// WorkPilot hands Voice Studio an id of 'wp-' + lead.id, and lead.id of a Firestore-backed WorkPilot lead IS the Firestore
// doc id of leads/<id>. (A lead created by pushCompletedLeadToTm has a doc id that itself starts with 'wp-', so the
// stripped id is tried first AND the raw one.) Hand-typed WorkPilot leads have small numeric ids and are not in the
// Firestore `leads` collection at all, so a purely numeric id is never looked up (it could only ever match the wrong doc).
export function stripWpPrefix(id) { return String(id || "").trim().replace(/^wp-/i, ""); }
export function leadIdCandidates(raw) {
  let s = String(raw || "").trim();
  if (!s) return [];
  const out = [];
  const add = (v) => { v = String(v || "").trim(); if (!v || out.includes(v)) return; if (!/^[A-Za-z0-9_-]{1,150}$/.test(v)) return; if (/^\d+$/.test(v)) return; if (/^(cb_|eva_|wp_)/.test(v)) return; out.push(v); };
  const once = stripWpPrefix(s), twice = stripWpPrefix(once);
  if (/^\d+$/.test(once)) return []; // a hand-typed WorkPilot lead: not a Firestore doc
  add(once); add(s); add(twice);
  return out;
}

const sv = (doc, k) => (((doc && doc.fields) || {})[k] || {}).stringValue || "";

// Decide which leads/<docId> a finished call is written to.
//   fetchLead(docId) -> Firestore doc object ({fields}) or null when it does not exist (throws on a real failure, so the caller retries instead of filing the call on the wrong row).
// kind:
//   "ai-row"    metadata id resolved to an existing ai-* row (the synced-call row): same full update as before, on that row.
//   "lead"      metadata id resolved to a real WorkPilot lead (Prospector / pushed / typed): only comment, lastCall*, email-if-empty.
//   "phone-row" nothing resolved: the historical ai-p<10 digits> row for that phone (or ai-<callId> with no phone).
export async function resolveCallTarget({ metadataLeadId, phone, callId, fetchLead }) {
  const tried = [];
  for (const cand of leadIdCandidates(metadataLeadId)) {
    tried.push(cand);
    const doc = await fetchLead(cand); // null = does not exist; a real failure (not 404) throws so the call is retried, never mis-filed
    if (doc) return { docId: cand, kind: /^ai-/.test(cand) ? "ai-row" : "lead", existing: doc, fromMetadata: true, tried };
  }
  const p = d10(phone);
  const docId = p.length === 10 ? "ai-p" + p : "ai-" + String(callId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
  return { docId, kind: "phone-row", existing: null, fromMetadata: false, tried };
}

// Only the fields a sync may write to a REAL (non-ai) WorkPilot lead. Never name / company / industry / notes the user typed.
export function realLeadFields({ comment, outcome, whenIso, agent, callId, email, existing }) {
  const f = { comment, lastCallOutcome: outcome, lastCallAt: whenIso, lastCallAgent: agent, lastCallId: String(callId) };
  if (email && !sv(existing, "email").trim()) f.email = email;
  return f;
}

// Prepend the new call to the existing comment, with the "Call ID" dedupe rule.
// Returns { skip:true } when the call is already on the row, otherwise { comment }.
export function mergeCallComment(newComment, oldComment, callId, max = 3000) {
  const old = String(oldComment || "");
  if (old && old.includes("Call ID " + callId)) return { skip: true };
  if (!old) return { comment: String(newComment).slice(0, max) };
  return { comment: (newComment + "\n\n—— Earlier call(s) to this number ——\n" + old).slice(0, max) };
}

// Full two-sided transcript for the per-call doc.
export function twoSidedTranscript(transcript, cap = 2500) {
  const lines = [];
  for (const t of Array.isArray(transcript) ? transcript : []) {
    const text = String((t && (t.text || t.content)) || "").trim();
    if (!text) continue;
    lines.push((t.role === "user" ? "They: " : "Agent: ") + text.replace(/\s+/g, " "));
  }
  return lines.join("\n").slice(0, cap);
}

// Outcomes that mean "we have their email": Email captured, Email captured (interested), and the Rachel combos.
export const isEmailOutcome = (out) => /\bemail captured\b/i.test(String(out || ""));

// Should this finished call queue the lavender tag? Pure; the caller supplies what it knows.
export function lavenderDecision({ enabled = LAVENDER_AUTOMATION_ENABLED, outcome, resolvedKind, fromMetadata, email, isTest, existing }) {
  if (!enabled) return { queue: false, why: "automation off" };
  if (isTest) return { queue: false, why: "test call" };
  if (!isEmailOutcome(outcome)) return { queue: false, why: "not an email outcome" };
  if (!fromMetadata || (resolvedKind !== "lead" && resolvedKind !== "ai-row")) return { queue: false, why: "call did not resolve to an existing WorkPilot lead" };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(email || ""))) return { queue: false, why: "no valid email" };
  if (sv(existing, "lavenderQueuedAt")) return { queue: false, why: "already queued for this lead" };
  return { queue: true, why: "" };
}

// Rolling capped log for the wp-sync-status blob. Entries are deduped by id+reason(+status); newest kept.
export function mergeLog(prev, add, cap = 40) {
  const out = Array.isArray(prev) ? prev.slice() : [];
  for (const e of add || []) {
    if (out.some((x) => x.id === e.id && x.reason === e.reason && x.status === e.status)) continue;
    out.push(e);
  }
  return out.slice(-cap);
}

// A Cartesia call with no end_time / unfamiliar status is "in progress" only while it can plausibly still be running
// (max call length is 10 minutes). Past that it is finished, whatever its status string says.
export function callIsFinished(c, nowMs = Date.now()) {
  if (c.end_time || /ended|completed|failed|no[_ -]?answer|busy|voicemail|cancel/i.test(String(c.status || ""))) return true;
  const st = c.start_time ? Date.parse(c.start_time) : NaN;
  return Number.isFinite(st) && nowMs - st > 30 * 60e3;
}
