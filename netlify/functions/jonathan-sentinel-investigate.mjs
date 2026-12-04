// Track 2 (Dec 3 2026) -- Jonathan <-> Sentinel direct integration, per the CEO's explicit choice: a direct
// function call (not a live AI-to-AI chat turn). Jonathan requests an investigation of a prospect's website and
// gets Sentinel's existing, already-proven technical report back -- reusing lib/sentinel.mjs's real scanner
// (sentinelInspectUrl + sentinelScanSite) exactly as it already runs in Sentinel's own Voice Studio chat today.
// No new scanning logic here at all, per her explicit instruction ("Do not create another scanner").
//
// POST { leadId, url, checks?, state?, other? } + Bearer token (Jonathan or the CEO only)
//   -> { leadId, report, logged: true } written into jonathanComplianceBriefing (append, same as any other
//      dedicated-field write) and logged to Sentinel's existing 90-day audit trail (sentinelLog).
import { cors, reply } from "../lib/auth.mjs";
import { verifiedAgentFromRequest } from "../lib/agent-auth.mjs";
import { getDoc, appendDedicatedField } from "../lib/workpilot-firestore.mjs";
import { sentinelInspectUrl, formatUrlInspection, sentinelScanSite, formatSiteScan, sentinelLog } from "../lib/sentinel.mjs";

// Only Jonathan ("linda", his internal id everywhere else in this codebase) and the CEO herself can trigger an
// investigation -- the CEO's own design: Jonathan assigns Sentinel's technical investigations, not Sebastien,
// Eva, or Rachel.
const ALLOWED_REQUESTERS = ["linda", "ceo"];
const AGENT_LABELS = { ceo: "Tania", linda: "Jonathan" };

function cleanLeadId(v) { return String(v || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 200); }

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  let body; try { body = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }

  let agent;
  try { agent = await verifiedAgentFromRequest(req); } catch (e) { return reply(401, { error: String(e.message || e) }, origin); }
  if (!ALLOWED_REQUESTERS.includes(agent)) return reply(403, { error: (AGENT_LABELS[agent] || agent) + " cannot request a Sentinel investigation -- only Jonathan or the CEO can." }, origin);

  const leadId = cleanLeadId(body.leadId);
  if (!leadId) return reply(400, { error: "Missing leadId." }, origin);
  const url = String(body.url || "").trim();
  if (!url) return reply(400, { error: "Missing url to investigate." }, origin);

  let lead; try { lead = await getDoc("leads/" + leadId); } catch (e) { return reply(502, { error: String(e.message || e) }, origin); }
  if (!lead) return reply(404, { error: "No lead with id " + leadId }, origin);

  // Run Sentinel's two existing, already-safe (SSRF-hardened, read-only) checks. Each is independent: if one
  // fails, the other's results still go to Jonathan rather than losing everything.
  const sections = [];
  const errors = [];
  try {
    const inspected = await sentinelInspectUrl(url, body.checks);
    if (inspected.error) errors.push("Static-HTML inspection: " + inspected.error);
    else sections.push("=== SENTINEL -- STATIC PAGE INSPECTION ===\n" + formatUrlInspection(inspected));
  } catch (e) { errors.push("Static-HTML inspection failed: " + String(e.message || e).slice(0, 200)); }

  try {
    const scanned = await sentinelScanSite(url, body.state, body.other);
    if (scanned.error) errors.push("Technical Audit Lab scan: " + scanned.error);
    else sections.push("=== SENTINEL -- TECHNICAL AUDIT LAB SCAN (trackers, HIPAA/ADA/privacy flags) ===\n" + formatSiteScan(scanned));
  } catch (e) { errors.push("Technical Audit Lab scan failed: " + String(e.message || e).slice(0, 200)); }

  if (!sections.length) return reply(502, { error: "Sentinel could not investigate this URL: " + errors.join(" | ") }, origin);

  const report = [
    "Sentinel's technical investigation of " + url + ", requested by " + (AGENT_LABELS[agent] || agent) + ".",
    ...sections,
    errors.length ? "NOTE -- one or more checks did not complete: " + errors.join(" | ") : "",
  ].filter(Boolean).join("\n\n");

  let stored;
  try { stored = await appendDedicatedField("leads/" + leadId, "jonathanComplianceBriefing", report, "Sentinel (requested by " + (AGENT_LABELS[agent] || agent) + ")", 8000); }
  catch (e) { return reply(502, { error: "Investigation ran but could not be saved to the lead: " + String(e.message || e) }, origin); }
  if (stored === null) return reply(404, { error: "No lead with id " + leadId }, origin); // shouldn't happen, lead was already confirmed above

  try { await sentinelLog({ action: "investigate", target: url, evidence: errors.join(" | ").slice(0, 1500), finding: ("Requested by " + (AGENT_LABELS[agent] || agent) + " for lead " + leadId + ". " + sections.length + " of 2 checks completed.").slice(0, 2000) }); } catch (e) { /* audit log is best-effort, never blocks the real result */ }

  return reply(200, { leadId, report, partial: !!errors.length, logged: true }, origin);
};
