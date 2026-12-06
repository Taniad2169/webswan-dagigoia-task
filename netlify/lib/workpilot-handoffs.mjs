// Track 2 (Dec 3 2026) -- automatic workflow progression: the moment all 3 required deliverables are on a
// lead (Sebastien's Prospect Intelligence, Email Content for Eva, Follow-up Script for Rachel), Mariska is
// notified automatically -- no one has to notice or click anything. Fires inline, as part of whichever
// dedicated-field write happens to complete the set (see workpilot-agent-fields.mjs), so no new scheduled
// function or polling job is needed (and no new Netlify invocation cost to report).
//
// Deliberately does NOT touch lead color/status yet -- that's still an open design question for the CEO
// (does an automated color win over a manual click, same as aiAuto() today, or the other way around?). This
// file only ever notifies Mariska; it never sets a color.
import { getDoc, patchDocFields } from "./workpilot-firestore.mjs";
import { addMessages } from "./team.mjs";

// CEO's correction, Dec 4: Sebastien's general prospect profile is separate from his 3 mandatory
// deliverables -- all 4 fields are the full departmental handoff set (Sebastien's profile, Eva's email,
// Rachel's script, Jonathan's compliance briefing). Jonathan's compliance briefing was wrongly omitted from
// this list before Dec 4.
export const REQUIRED_FOR_HANDOFF = ["sebastienProspectIntelligence", "evaEmailContent", "rachelFollowupScript", "jonathanComplianceBriefing"];

// CEO's correction, Dec 6 2026, superseding the Dec 4 color rule below: "the lead must turn gray when Eva
// successfully creates the validated Gmail draft... Jonathan's briefing and Rachel's script must continue
// processing independently without blocking this transition... gray does not mean the entire pipeline is
// complete." Draft-readiness (the CEO's own signal that her email is ready to review) and departmental
// readiness (Rachel/Jonathan's own gates before they call/consult) are two separate conditions.
//
// CORRECTED Dec 6 2026 (CSO/Gips caught this): draft-readiness does NOT belong in this function. It was
// originally wired to fire the moment `evaEmailContent` landed on the Firestore lead doc -- but that field is
// just Sebastien's own authored copy of the content he handed to Eva (team.mjs item 49: he writes it himself,
// straight into this dedicated field, as his own record), written through workpilot-agent-fields.mjs. It says
// nothing about whether Eva's queue ever ran, whether Gmail accepted the draft, or whether the DSML guard
// (agent-actions.mjs) rejected the content. Firing gray here meant a lead could show gray while no draft
// existed in Gmail at all -- exactly the gap the CEO described ("you could see a gray lead, open Gmail and
// discover the email isn't there"). The real draft-readiness signal now lives where the real Gmail call
// actually happens -- team-jobs.mjs's evaQueue(), in both its "prewritten" (lavender/compliance) and legacy
// branches, each gated on scriptCallBiz's own r.ok from the Gmail API -- see the setWorkflowStatus call added
// there. This function keeps only the departmental-readiness half, which was never the problem.
//
// Call after ANY successful write to one of REQUIRED_FOR_HANDOFF. The notification below is idempotent per
// lead (its own marker field), so this is safe to call on every qualifying write.
export async function checkAndNotifyHandoff(leadId) {
  const doc = await getDoc("leads/" + leadId);
  if (!doc) return { ready: false, notified: false, missing: REQUIRED_FOR_HANDOFF.slice() };
  const label = doc.fields.companyName || doc.fields.name || leadId;

  // DEPARTMENTAL READINESS -- all 4 deliverables. The signal that Rachel's script and Jonathan's briefing
  // (which still have their own mandatory field checks wherever Rachel/Jonathan actually place a call or run
  // a consultation) are both in, not just Eva's. Never sets a color -- see evaQueue() for that.
  const missing = REQUIRED_FOR_HANDOFF.filter((f) => !doc.fields[f]);
  if (missing.length) return { ready: false, notified: false, missing };
  if (doc.fields.handoffNotified === "true") return { ready: true, notified: false, missing: [] };
  await patchDocFields("leads/" + leadId, { handoffNotified: "true" }, 10);
  try {
    await addMessages("mariska", [{ role: "agent", kind: "success", text: "✅ All 4 departmental deliverables are in for " + label + " (Sebastien's profile, Eva's email, Rachel's follow-up script, Jonathan's compliance briefing) — Rachel and Jonathan are both cleared to act." }]);
  } catch (e) { /* notification is best-effort; the real completion state above is what matters */ }
  return { ready: true, notified: true, missing: [] };
}
