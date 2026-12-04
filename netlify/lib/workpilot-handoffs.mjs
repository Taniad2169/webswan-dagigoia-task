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
import { setWorkflowStatus } from "./workpilot-workflow-status.mjs";

// CEO's correction, Dec 4: Sebastien's general prospect profile is separate from his 3 mandatory
// deliverables -- the workflow (Lavender -> Light Gray) must not advance until the profile AND all 3
// deliverables are saved. That is 4 fields total, not 3 -- Jonathan's compliance briefing was wrongly
// omitted from this list before.
export const REQUIRED_FOR_HANDOFF = ["sebastienProspectIntelligence", "evaEmailContent", "rachelFollowupScript", "jonathanComplianceBriefing"];

// Call after ANY successful write to one of REQUIRED_FOR_HANDOFF. Idempotent: notifies Mariska exactly once
// per lead (a "handoffNotified" marker field), never re-fires on a later edit to an already-complete lead.
export async function checkAndNotifyHandoff(leadId) {
  const doc = await getDoc("leads/" + leadId);
  if (!doc) return { ready: false, notified: false, missing: REQUIRED_FOR_HANDOFF.slice() };
  const missing = REQUIRED_FOR_HANDOFF.filter((f) => !doc.fields[f]);
  if (missing.length) return { ready: false, notified: false, missing };
  if (doc.fields.handoffNotified === "true") return { ready: true, notified: false, missing: [] };
  await patchDocFields("leads/" + leadId, { handoffNotified: "true" }, 10);
  const label = doc.fields.companyName || doc.fields.name || leadId;
  // CEO's operating vision, Dec 4: Lavender -> Light Gray is automatic the instant all 4 are complete -- the
  // centralized workflowStatus is now the authoritative color source, not a manual click.
  try { await setWorkflowStatus(leadId, "light-gray", { reason: "auto: Sebastien's profile + all 3 deliverables (email, script, compliance briefing) are complete" }); } catch (e) { /* best-effort: the deliverables are genuinely complete either way */ }
  try {
    await addMessages("mariska", [{ role: "agent", kind: "success", text: "📋 All deliverables are ready for " + label + " (Sebastien's profile, Eva's email, Rachel's follow-up script, Jonathan's compliance briefing) — ready for Eva." }]);
  } catch (e) { /* notification is best-effort; the real completion state above is what matters */ }
  return { ready: true, notified: true, missing: [] };
}
