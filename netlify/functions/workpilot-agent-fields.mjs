// Track 2 (Dec 3 2026) -- the gated endpoint for WorkPilot's 5 new dedicated intelligence fields.
// POST { action: "login", agent, passcode }                      -> { agent, token, exp } or { error }
// POST { action: "field_get", field, leadId }  + Bearer token    -> { leadId, field, value }
// POST { action: "field_set", field, leadId, text, mode? } + token -> { leadId, field, mode, ok }
//
// Identity for field_get/field_set comes ONLY from the verified session token (see lib/agent-auth.mjs) -- the
// CEO's explicit instruction, Dec 3: "Do not trust a caller-supplied agent name as proof of identity." There is
// no "agent" field read from the request body anywhere below except inside action "login" itself, where it is
// the thing BEING verified against a passcode, not trusted on its own.
//
// The 4 existing WorkPilot note boxes (My notes, Call script, Jenna's notes, Their notes) are completely
// untouched by this file -- they keep writing the way they always have. This endpoint only ever reads or writes
// the 5 NEW dedicated fields listed in lib/agent-auth.mjs's DEDICATED_FIELDS.
import { cors, reply } from "../lib/auth.mjs";
import { agentLogin, verifiedAgentFromRequest, agentCan, DEDICATED_FIELDS, AGENT_IDS, revokeAgentSessions } from "../lib/agent-auth.mjs";
import { getDoc, appendDedicatedField, patchDocFields } from "../lib/workpilot-firestore.mjs";
import { checkAndNotifyHandoff, REQUIRED_FOR_HANDOFF } from "../lib/workpilot-handoffs.mjs";
import { setWorkflowStatus, getWorkflowStatus, WORKFLOW_STATUSES } from "../lib/workpilot-workflow-status.mjs";

const AGENT_LABELS = { ceo: "Tania", mariska: "Mariska", sebastien: "Sebastien", eva: "Eva", rachel: "Rachel", linda: "Jonathan", jenna: "Jenna", george: "George" };
// Generous vs. the legacy 3,000-char comment field (that cap is what caused the call-history truncation problem
// fixed earlier tonight) -- these are new, dedicated fields, not shared with anything else, so there's no reason
// to inherit that limit here.
const FIELD_CAP = 8000;

function cleanLeadId(v) { return String(v || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 200); }

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  let body; try { body = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }
  const action = String(body.action || "");

  if (action === "login") {
    const result = await agentLogin(body.agent, body.passcode);
    if (result.error) return reply(401, result, origin);
    return reply(200, result, origin);
  }

  // Every other action requires a verified session token. Identity comes ONLY from here.
  let agent;
  try { agent = await verifiedAgentFromRequest(req); } catch (e) { return reply(401, { error: String(e.message || e) }, origin); }

  if (action === "field_get") {
    const field = String(body.field || "");
    if (!DEDICATED_FIELDS.includes(field)) return reply(400, { error: "Unknown field: " + field }, origin);
    if (!agentCan(agent, field, "read")) return reply(403, { error: (AGENT_LABELS[agent] || agent) + " does not have read access to " + field }, origin);
    const leadId = cleanLeadId(body.leadId);
    if (!leadId) return reply(400, { error: "Missing leadId." }, origin);
    let doc; try { doc = await getDoc("leads/" + leadId); } catch (e) { return reply(502, { error: String(e.message || e) }, origin); }
    if (!doc) return reply(404, { error: "No lead with id " + leadId }, origin);
    return reply(200, { leadId, field, value: doc.fields[field] || "" }, origin);
  }

  if (action === "field_set") {
    const field = String(body.field || "");
    if (!DEDICATED_FIELDS.includes(field)) return reply(400, { error: "Unknown field: " + field }, origin);
    if (!agentCan(agent, field, "write")) return reply(403, { error: (AGENT_LABELS[agent] || agent) + " does not have write access to " + field }, origin);
    const leadId = cleanLeadId(body.leadId);
    if (!leadId) return reply(400, { error: "Missing leadId." }, origin);
    const text = String(body.text || "").trim();
    if (!text) return reply(400, { error: "Missing text." }, origin);
    // append (timestamped, preserves prior history underneath -- same non-destructive principle as the existing
    // "My notes" stampNote button) is the default and the safe choice; replace is opt-in and explicit. Both paths
    // reuse the same shared appendDedicatedField/patchDocFields helpers the Jonathan<->Sentinel integration uses.
    const mode = body.mode === "replace" ? "replace" : "append";
    const label = AGENT_LABELS[agent] || agent;
    try {
      if (mode === "replace") {
        const exists = await getDoc("leads/" + leadId);
        if (!exists) return reply(404, { error: "No lead with id " + leadId }, origin);
        const stamp = "[" + new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT · " + label + "]";
        await patchDocFields("leads/" + leadId, { [field]: (stamp + "\n" + text).slice(0, FIELD_CAP) }, FIELD_CAP);
      } else {
        const result = await appendDedicatedField("leads/" + leadId, field, text, label, FIELD_CAP);
        if (result === null) return reply(404, { error: "No lead with id " + leadId }, origin);
      }
    } catch (e) { return reply(502, { error: String(e.message || e) }, origin); }
    let handoff = null;
    if (REQUIRED_FOR_HANDOFF.includes(field)) {
      try { handoff = await checkAndNotifyHandoff(leadId); } catch (e) { /* best-effort: the field write above already succeeded and is the real result */ }
    }
    return reply(200, { leadId, field, mode, ok: true, ...(handoff ? { handoff } : {}) }, origin);
  }

  // CEO's operating vision, Dec 4: "Preserve manual controls exclusively for deliberate CEO
  // overrides, corrections, and exceptional decisions. Record the reason, timestamp, and
  // previous status." Any authenticated agent may READ a lead's status (useful for Mariska's
  // panel and the frontend color display); only the CEO may manually override it. This never
  // touches any other field or triggers any email/call/booking -- setWorkflowStatus only ever
  // writes the status + its history, by the same architectural invariant every automatic
  // transition in this file already relies on.
  if (action === "status_get") {
    const leadId = cleanLeadId(body.leadId);
    if (!leadId) return reply(400, { error: "Missing leadId." }, origin);
    let result; try { result = await getWorkflowStatus(leadId); } catch (e) { return reply(502, { error: String(e.message || e) }, origin); }
    if (!result) return reply(404, { error: "No lead with id " + leadId }, origin);
    return reply(200, result, origin);
  }

  if (action === "status_override") {
    if (agent !== "ceo") return reply(403, { error: "Only the CEO can manually override a lead's workflow status." }, origin);
    const leadId = cleanLeadId(body.leadId);
    if (!leadId) return reply(400, { error: "Missing leadId." }, origin);
    const status = String(body.status || "");
    if (!WORKFLOW_STATUSES.includes(status)) return reply(400, { error: "Unknown status: " + status + ". Must be one of: " + WORKFLOW_STATUSES.join(", ") }, origin);
    const reason = String(body.reason || "").trim();
    if (!reason) return reply(400, { error: "A reason is required for every manual override." }, origin);
    let result; try { result = await setWorkflowStatus(leadId, status, { reason, by: "ceo", manual: true }); } catch (e) { return reply(502, { error: String(e.message || e) }, origin); }
    if (!result) return reply(404, { error: "No lead with id " + leadId }, origin);
    return reply(200, result, origin);
  }

  // CEO's operating vision, Dec 4, authentication security review: "revocation" -- an agent can invalidate
  // every session token issued to them before right now (e.g. "I think my token leaked" -- a self-service "log
  // out everywhere"); the CEO can additionally do this for ANY agent (e.g. after a passcode rotation). Identity
  // for the REQUESTER comes only from the verified token above, same as every other action here; the target
  // agent, when different from the requester, is checked against that same verified identity, never trusted
  // from the body alone.
  if (action === "revoke_sessions") {
    const target = String(body.targetAgent || agent).toLowerCase().trim();
    if (target !== agent && agent !== "ceo") return reply(403, { error: "Only the CEO can revoke another agent's sessions." }, origin);
    if (!AGENT_IDS.includes(target)) return reply(400, { error: "Unknown agent: " + target }, origin);
    let result; try { result = await revokeAgentSessions(target); } catch (e) { return reply(502, { error: String(e.message || e) }, origin); }
    return reply(200, result, origin);
  }

  return reply(400, { error: "Unknown action: " + action }, origin);
};
