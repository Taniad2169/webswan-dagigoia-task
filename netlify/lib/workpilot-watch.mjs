// ClaudieBoo's WorkPilot watch (Tania, Dec 24 2026): "have him watch WorkPilot to make sure nothing is broken ... when a lead is
// pushed from the dialer he watches the color codes change as it goes from one agent to the next until it gets to me ... he is the
// boss, the manager of WorkPilot ... anytime there is a glitch he brings it to Mariska and Sentinel."
//
// READ-ONLY. This only looks and reports. It never changes a lead, a color, a setting or a schedule, and it never sends an email or
// places a call; it posts a plain-language note in ClaudieBoo's own chat and hands the same note to Mariska and Sentinel (their
// green dot). It cannot repair code: real bugs still go to Tania and to Claude Code.
//
// It rides on the existing 30-minute team-schedule job, so it adds NO new schedule and no extra invocations.
//
// What it watches, from the backend-authoritative workflowStatus on each lead (workpilot-workflow-status.mjs, Dec 4 2026) and its
// append-only history (most recent first):
//   new (green, has an email) -> lavender (Sebastien) -> light-gray (Eva's draft) -> gray-check (draft pushed from Gmail, done)
//   light-green = Rebecca's calls for Jonathan, orange = a hot lead that wants Tania, charcoal-gray = Jonathan could not book.
// and the dialer-to-WorkPilot call sync (wp-sync-status).
//
// The time limits below are ASSUMPTIONS made by Claude on Dec 24 2026, not numbers Tania gave; she can change them here.
import { serviceAccountToken, PROJECT } from "./workpilot-firestore.mjs";

export const STAGE_LIMITS_HOURS = {
  // status: { limit, urgent, owner, meaning }
  "lavender": { limit: 24, urgent: 48, owner: "Sebastien and Eva", meaning: "lavender: Sebastien is writing the email and Eva has not saved the draft yet" },
  "light-gray": { limit: 24, urgent: 72, owner: "Tania", meaning: "light grey: the draft is ready and waiting for Tania to push it from Gmail" },
  // Tania, Dec 25 2026: "me, Sebastien, Eva, me, Rebecca, Jonathan and me" -- after Done the lead is Rebecca's until she books Jonathan.
  "gray-check": { limit: 72, urgent: 120, owner: "Rebecca", meaning: "grey with the Done check: the email went out and Rebecca has not booked Jonathan yet" },
  "light-green": { limit: 72, urgent: 120, owner: "Jonathan", meaning: "light green: Rebecca booked Jonathan and his call is not finished" },
  "orange": { limit: 12, urgent: 24, owner: "Tania", meaning: "orange: a hot lead who wants to talk to Tania is still waiting" },
};
// charcoal-gray (Jonathan could not book) is the end of the line, so it is never flagged as stuck.

// Tania, Dec 25 2026: "I am waiting after January 1st to continue the flow, around the 9th of January. Anything stuck on or after
// the 9th needs my attention." Until this date (Pacific) ClaudieBoo keeps watching but tells nobody, and keeps no "already told"
// memory, so on Jan 9 everything still stuck is reported at once.
export const QUIET_UNTIL = "2027-01-09";
export function isQuiet(nowMs = Date.now(), until = QUIET_UNTIL) {
  const d = new Date(nowMs).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); // YYYY-MM-DD
  return d < until;
}

// Rebecca's follow-up calls (the step after Done): one she could not place is a hiccup even before the stage clock runs out.
// Reads Voice Studio's "rachel-followups" list (Rebecca makes these calls since Dec 8 2026).
export function findFollowupProblems(list, maxTries = 3) {
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || c.status !== "scheduled") continue;
    const note = String(c.autoNote || "");
    const name = c.business || c.name || "a follow-up";
    if (Number(c.autoTries || 0) >= maxTries) out.push({ key: "rebecca:" + c.id, kind: "rebecca", severity: "urgent", text: "Rebecca gave up calling " + name + " after " + maxTries + " tries" + (note ? " (" + note.replace(/^auto-dial:\s*/, "").slice(0, 140) + ")" : "") + "." });
    else if (/NEEDS REVIEW/i.test(note)) out.push({ key: "rebecca:" + c.id, kind: "rebecca", severity: "watch", text: "Rebecca is waiting on Tania for " + name + ": " + note.replace(/^auto-dial:\s*/, "").slice(0, 140) + "." });
    else if (c.approved === false) out.push({ key: "rebecca-ok:" + c.id, kind: "rebecca", severity: "watch", text: "Rebecca's follow-up for " + name + " is waiting for Tania's OK on the script." });
  }
  return out;
}

export const REALERT_AFTER_HOURS = 24; // the same problem is mentioned again only after this long, so chats are not spammed every 30 minutes
export const SYNC_STALE_HOURS = 3;     // the call sync normally runs every 15 minutes on weekdays during the work day

const H = 3600e3;
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

// Hours a lead has been in its CURRENT stage: from the newest history entry that moved it INTO that stage, else from the
// document's last update.
export function hoursInStage(lead, nowMs) {
  let hist = [];
  try { hist = JSON.parse(lead.workflowStatusHistory || "[]"); if (!Array.isArray(hist)) hist = []; } catch (e) { hist = []; }
  const e = hist.find((x) => x && x.to === lead.workflowStatus && x.at);
  const since = Date.parse((e && e.at) || lead.updateTime || "");
  if (!Number.isFinite(since)) return null;
  return Math.max(0, (nowMs - since) / H);
}

// Pure: turns the leads into a list of problems. Each finding has a stable key so the same problem is not repeated.
export function findStuckLeads(leads, nowMs = Date.now()) {
  const out = [];
  for (const lead of leads || []) {
    const rule = STAGE_LIMITS_HOURS[lead.workflowStatus];
    if (!rule) continue;
    const hrs = hoursInStage(lead, nowMs);
    if (hrs == null || hrs < rule.limit) continue;
    out.push({
      key: "stuck:" + lead.id + ":" + lead.workflowStatus,
      kind: "stuck", severity: hrs >= rule.urgent ? "urgent" : "watch",
      leadId: lead.id, name: lead.name || lead.id, status: lead.workflowStatus,
      hours: Math.round(hrs), owner: rule.owner, meaning: rule.meaning,
    });
  }
  return out.sort((a, b) => (a.severity === b.severity ? b.hours - a.hours : a.severity === "urgent" ? -1 : 1));
}

// Pure: problems with the dialer-to-WorkPilot call sync (the "wp-sync-status" record the AI-calls sync writes).
export function findSyncProblems(st, nowMs = Date.now(), withinWorkHours = true) {
  const out = [];
  if (!st || typeof st !== "object") return out;
  const at = Date.parse(st.at || "");
  if (withinWorkHours && Number.isFinite(at) && (nowMs - at) / H > SYNC_STALE_HOURS)
    out.push({ key: "sync:stale", kind: "sync", severity: "urgent", text: "The call sync has not run since " + new Date(at).toISOString() + ", more than " + SYNC_STALE_HOURS + " hours ago, so new calls may not be reaching WorkPilot." });
  if (num(st.errors) > 0 || st.ok === false)
    out.push({ key: "sync:errors", kind: "sync", severity: "urgent", text: "The last call sync had " + num(st.errors) + " error(s)" + (st.error ? ": " + String(st.error).slice(0, 200) : ".") });
  const recent = (Array.isArray(st.writeErrors) ? st.writeErrors : []).filter((w) => Date.parse((w && w.at) || "") > nowMs - 2 * H);
  if (recent.length) out.push({ key: "sync:writes", kind: "sync", severity: "watch", text: recent.length + " call(s) could not be written to WorkPilot in the last 2 hours (for example: " + String((recent[recent.length - 1] || {}).error || (recent[recent.length - 1] || {}).reason || "unknown").slice(0, 160) + ")." });
  return out;
}

// Pure: only mention what is new, or what has been unresolved for REALERT_AFTER_HOURS. Returns { toReport, nextState }.
export function dedupe(findings, state, nowMs = Date.now()) {
  const prev = (state && state.seen) || {};
  const nextSeen = {}, toReport = [];
  for (const f of findings) {
    const last = prev[f.key] || 0;
    if (!last || nowMs - last >= REALERT_AFTER_HOURS * H) { toReport.push(f); nextSeen[f.key] = nowMs; }
    else nextSeen[f.key] = last;       // still open, already told, keep the old time
  }
  return { toReport, nextState: { seen: nextSeen, at: nowMs } }; // anything no longer found is dropped = resolved
}

const hrsWord = (h) => (h >= 48 ? Math.round(h / 24) + " days" : h + " hours");
export function formatReport(findings) {
  const stuck = findings.filter((f) => f.kind === "stuck"), sync = findings.filter((f) => f.kind === "sync"), reb = findings.filter((f) => f.kind === "rebecca");
  const urgent = findings.filter((f) => f.severity === "urgent").length;
  let t = "## 🛰️ WorkPilot watch: " + (urgent ? urgent + " thing(s) need attention" : "something to keep an eye on") + "\n";
  if (sync.length) t += "\n**Dialer sync**\n" + sync.map((f) => "- " + (f.severity === "urgent" ? "🔴 " : "🟡 ") + f.text).join("\n") + "\n";
  if (reb.length) t += "\n**Rebecca's follow-up calls**\n" + reb.map((f) => "- " + (f.severity === "urgent" ? "🔴 " : "🟡 ") + f.text).join("\n") + "\n";
  if (stuck.length) t += "\n**Leads stuck in a stage**\n" + stuck.slice(0, 15).map((f) => "- " + (f.severity === "urgent" ? "🔴 " : "🟡 ") + f.name + " has been in " + f.meaning + " for " + hrsWord(f.hours) + " (owner: " + f.owner + ")").join("\n") + (stuck.length > 15 ? "\n- ...and " + (stuck.length - 15) + " more" : "") + "\n";
  t += "\nI only watch and report. I did not change anything. Mariska and Sentinel have been told too.";
  return t;
}

// Reads WorkPilot leads that have a workflow status. Only the few fields needed (never transcripts or notes).
export async function fetchStatusLeads(limit = 400) {
  const token = await serviceAccountToken();
  const q = { structuredQuery: {
    from: [{ collectionId: "leads" }],
    where: { fieldFilter: { field: { fieldPath: "workflowStatus" }, op: "GREATER_THAN", value: { stringValue: "" } } },
    select: { fields: ["workflowStatus", "workflowStatusHistory", "name", "companyName", "decisionMakerName"].map((fieldPath) => ({ fieldPath })) },
    limit,
  } };
  const r = await fetch("https://firestore.googleapis.com/v1/projects/" + PROJECT + "/databases/(default)/documents:runQuery", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify(q) });
  const d = await r.json().catch(() => []);
  if (!r.ok || !Array.isArray(d)) throw new Error("WorkPilot database " + r.status);
  const g = (f, k) => (f[k] && (f[k].stringValue || f[k].integerValue)) || "";
  return d.filter((x) => x.document).map((x) => { const f = x.document.fields || {};
    return { id: x.document.name.split("/").pop(), updateTime: x.document.updateTime, workflowStatus: g(f, "workflowStatus"), workflowStatusHistory: g(f, "workflowStatusHistory"),
      name: g(f, "companyName") || g(f, "name") || g(f, "decisionMakerName") }; });
}

// The runner. All outside things are passed in, so tests need no network.
//   deps: { now, fetchLeads, getSyncStatus, getState, setState, post(agent, msg) }
export async function runWorkflowWatch(deps) {
  const nowMs = (deps.now ? deps.now() : Date.now());
  const findings = []; const problems = [];
  try { findings.push(...findStuckLeads(await deps.fetchLeads(), nowMs)); }
  catch (e) { problems.push({ key: "watch:db", kind: "sync", severity: "urgent", text: "I could not read WorkPilot's lead database (" + String(e.message || e).slice(0, 160) + "), so I cannot check the colors right now." }); }
  try { findings.push(...findSyncProblems(await deps.getSyncStatus(), nowMs, true)); } catch (e) {}
  try { if (deps.getFollowups) findings.push(...findFollowupProblems(await deps.getFollowups())); } catch (e) {}
  findings.push(...problems);
  if (isQuiet(nowMs, deps.quietUntil)) return { checked: true, found: findings.length, reported: 0, quiet: true };

  const state = (await deps.getState()) || {};
  const { toReport, nextState } = dedupe(findings, state, nowMs);
  await deps.setState(nextState);
  if (!toReport.length) return { checked: true, found: findings.length, reported: 0 };

  const text = formatReport(toReport);
  const short = "🛰️ From ClaudieBoo (WorkPilot watch), the flow is Tania -> Sebastien -> Eva -> Tania (send + Done) -> Rebecca -> Jonathan -> Tania:\n\n" + toReport.slice(0, 8).map((f) => "- " + (f.kind === "stuck" ? f.name + " is stuck in " + f.meaning + " (" + hrsWord(f.hours) + ", " + f.owner + ")" : f.text)).join("\n") + "\n\nPlease take a look" + (toReport.some((f) => f.kind === "sync") ? " (Sentinel: the dialer/sync side is yours to check and report on; you only look, you do not change settings)" : "") + ", and tell Tania if you find the cause. Real code bugs go to Tania and Claude Code.";
  await deps.post("claude", { role: "agent", kind: "watch", text });
  await deps.post("mariska", { role: "user", kind: "handoff", from: "claude", text: short });
  await deps.post("sentinel", { role: "user", kind: "handoff", from: "claude", text: short });
  return { checked: true, found: findings.length, reported: toReport.length };
}
