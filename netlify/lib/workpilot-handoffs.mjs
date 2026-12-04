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
  try {
    await addMessages("mariska", [{ role: "agent", kind: "success", text: "📋 All 3 deliverables are ready for " + label + " (Sebastien's profile, Eva's email, Rachel's follow-up script) — ready for the next step." }]);
  } catch (e) { /* notification is best-effort; the real completion state above is what matters */ }
  return { ready: true, notified: true, missing: [] };
}
