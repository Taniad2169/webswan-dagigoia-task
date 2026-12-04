// Track 2 (Dec 4 2026) -- the centralized, backend-authoritative lead workflow status, per the CEO's explicit
// operating vision: "The centralized Firestore workflow status must be the authoritative source. The color
// displayed in WorkPilot must reflect that status. Do not require the CEO to manually change colors throughout
// the day."
//
// Design invariant (what keeps a manual override SAFE, per her explicit requirement that an override must
// never accidentally trigger duplicate emails/calls/appointments): this module only ever WRITES a status label
// and an append-only history of who set it and why. Nothing reads this field to decide whether to send an
// email, place a call, or book anything -- every real side effect (Eva's draft, Rachel's call, Jonathan's
// booking) is triggered by its OWN originating event (a deliverable being saved, a prospect saying yes on a
// live call), never by watching this status field change. So setting -- or re-setting, or overriding -- a
// status here can never, by construction, cause a duplicate action elsewhere. If that ever stops being true (a
// future piece of code starts reacting to workflowStatus changes), this invariant must be re-examined.
import { getDoc, patchDocFields } from "./workpilot-firestore.mjs";

// The CEO's pipeline, in order. "new" is the implicit starting state (field absent).
export const WORKFLOW_STATUSES = ["lavender", "light-gray", "gray-check", "light-green", "orange", "charcoal-gray"];

const HISTORY_CAP = 40; // most-recent-first; plenty for a CEO reviewing how a lead got where it is, without growing unbounded

// Sets a lead's workflow status. `reason` is required and always recorded (automatic transitions pass a short
// machine reason like "auto: all 4 deliverables complete"; a CEO override passes her own words). `manual: true`
// marks it as a deliberate CEO override in the history (vs. an automatic pipeline transition) -- purely a label
// for her own review; it changes no behavior elsewhere, per the invariant above.
export async function setWorkflowStatus(leadId, status, { reason, by = "system", manual = false } = {}) {
  if (!WORKFLOW_STATUSES.includes(status)) throw new Error("Unknown workflow status: " + status);
  if (!reason) throw new Error("setWorkflowStatus requires a reason (automatic or CEO-given) -- never a silent status change.");
  const path = "leads/" + leadId;
  const doc = await getDoc(path);
  if (!doc) return null; // caller decides what "no such lead" means
  const previousStatus = doc.fields.workflowStatus || "new";
  if (previousStatus === status && !manual) return { leadId, status, changed: false }; // automatic re-fire of an already-current status is a no-op, not a new history entry
  let history = [];
  try { history = JSON.parse(doc.fields.workflowStatusHistory || "[]"); if (!Array.isArray(history)) history = []; } catch (e) { history = []; }
  history.unshift({ at: new Date().toISOString(), from: previousStatus, to: status, by, manual, reason: String(reason).slice(0, 500) });
  history = history.slice(0, HISTORY_CAP);
  await patchDocFields(path, { workflowStatus: status, workflowStatusHistory: JSON.stringify(history) }, 12000);
  return { leadId, status, changed: true, previousStatus };
}

export async function getWorkflowStatus(leadId) {
  const doc = await getDoc("leads/" + leadId);
  if (!doc) return null;
  let history = [];
  try { history = JSON.parse(doc.fields.workflowStatusHistory || "[]"); if (!Array.isArray(history)) history = []; } catch (e) { history = []; }
  return { leadId, status: doc.fields.workflowStatus || "new", history };
}
