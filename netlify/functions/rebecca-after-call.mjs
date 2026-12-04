// CEO Executive Directive, Dec 5 2026, CTO implementation requirement #9: "All calls must synchronize with
// WorkPilot, including unanswered calls, unsuccessful calls, completed conversations, and confirmed
// appointments." Rebecca had no after-call reporting of her own -- her calls are placed on-demand through
// voice-calls.mjs (not the scheduled "callbacks" list Jonathan/Alek use), and nothing wrote her outcomes to
// WorkPilot or briefed Mariska before this. This fills that gap, modeled on jonathan-after-call.mjs's pattern.
//
// DORMANT BY DESIGN (no schedule set): per CLAUDE.md's rule to tell Tania the per-week invocation cost before
// any new scheduled function goes live, this ships fully built but turned off. To activate, add e.g.:
//   export const config = { schedule: "*/15 13-23,0 * * 1-6" };  // matches Rebecca's Mon-Sat on-demand window
// At that cadence (96 runs/day x 6 days = 576 runs/week), each run is one cheap Blobs read when nothing of
// hers has finished since the last check (the common case) -- real work (a Cartesia read + one short AI
// classification + a couple of Blobs/WorkPilot writes) only happens on the runs where one of her calls has
// actually just finished. Tell Tania this estimate and get her go-ahead before adding the schedule.
import { getStore } from "@netlify/blobs";
import { addMessages, getSettings, askAI, brainFor, teamStore, queueSebastienAction } from "../lib/team.mjs";
import { confirmedAppointment } from "./jonathan-after-call.mjs";
import { CAMPAIGN_LABELS } from "../lib/rebecca-campaigns.mjs";

export const config = {};
const API = "https://api.cartesia.ai";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
const d10 = (v) => String(v || "").replace(/\D/g, "").slice(-10);
const pretty = (p) => { const d = d10(p); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(p || "unknown"); };
const ptDate = (iso) => { try { return new Date(iso).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT"; } catch (e) { return "soon"; } };

export default async () => {
  if (!process.env.CARTESIA_API_KEY) return new Response("no key");
  const store = getStore({ name: "voice-studio", consistency: "strong" });
  const ids = (await store.get("agent-ids", { type: "json" }).catch(() => null)) || {};
  const agentId = process.env.CARTESIA_AGENT_REBECCA || ids.rebecca || "";
  if (!agentId) return new Response("no rebecca agent id configured yet");

  const reported = new Set((await store.get("rebecca-reported", { type: "json" }).catch(() => null)) || []);
  const since = new Date(Date.now() - 24 * 3600e3).toISOString();
  const q = new URLSearchParams({ agent_id: agentId, limit: "50", expand: "transcript", start_time_gte: since });
  const r = await fetch(API + "/agents/calls?" + q, { headers: { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ } });
  if (!r.ok) return new Response("cartesia " + r.status);
  const calls = ((await r.json()).data || []).map((c) => ({ ...c, _id: c.id || c.agent_call_id || "" })).filter((c) => c._id && !reported.has(c._id));
  if (!calls.length) return new Response("nothing new");

  const st = teamStore();
  const snap = (await st.get("wp-snapshot", { type: "json" })) || { leads: [], manual: [] };
  const allLeads = [...(snap.manual || []), ...(snap.leads || [])];
  const s = await getSettings();
  let changed = false;

  for (const call of calls) {
    const done = call.end_time || call.ended_at || /complet|ended|failed|cancel|no.?answer|busy/i.test(String(call.status || ""));
    if (!done) continue; // still in progress -- try again next run
    changed = true;
    reported.add(call._id);

    const meta = call.metadata || {};
    const phone = (call.telephony_params && call.telephony_params.to) || meta.to_number || meta.phone || "";
    const campaignKey = meta.campaign || "";
    const campaignLabel = CAMPAIGN_LABELS[campaignKey] || campaignKey || "unassigned campaign";
    const tr = (Array.isArray(call.transcript) ? call.transcript : []).filter((t) => t && (t.text || t.content));
    const said = tr.filter((t) => t.role === "user").map((t) => String(t.text || t.content || "").trim()).join(" ");
    const reason = String(call.end_reason || call.endReason || call.status || "").replace(/_/g, " ");
    const lines = tr.map((t) => (t.role === "user" ? "Them: " : "Rebecca: ") + String(t.text || t.content || "").trim()).join("\n").slice(0, 6000);
    const lead = allLeads.find((l) => l.phone && d10(l.phone) === d10(phone));

    // ---------- unanswered / unsuccessful: voicemail, no answer, hang-up before a real conversation ----------
    if (!said.trim()) {
      const outcome = /voicemail/i.test(reason) ? "voicemail (no message left)" : "no answer (" + (reason || "no answer") + ")";
      if (lead) { try { await queueSebastienAction("comment", { leadId: lead.id, text: "Rebecca's call attempt: " + outcome + " -- campaign: " + campaignLabel, tag: "note", __by: "linda" }); } catch (e) {} }
      try { await addMessages("mariska", [{ role: "user", kind: "handoff", from: "rebecca", text: "📨 From Rebecca (automatic -- call attempt):\n\n" + (lead ? (lead.business || lead.name) : pretty(phone)) + " · " + pretty(phone) + "\n" + campaignLabel + "\n📵 " + outcome }]); } catch (e) {}
      continue;
    }

    // ---------- a real conversation happened: ask for a factual note + structured outcome, one isolated pass ----------
    let noteText = "", emailCaptured = "", permission = false, objections = "", questions = "", appointmentAgreed = false, appointmentWhen = "";
    try {
      const ask = `Read this real phone call Rebecca (WebSwan's Business Development Representative, Outbound) made to a prospect about ${campaignLabel}.\n\nTRANSCRIPT:\n${lines || "(empty)"}\n\nReply with exactly these lines, nothing else:\nNOTE: a short, factual, plain-English note (2-4 sentences) on what was actually discussed and the outcome -- for the prospect's CRM profile. Never invent anything not in the transcript.\nEMAIL: the email address captured, if any, exactly as said on the call -- otherwise "none".\nPERMISSION: YES only if the prospect clearly agreed to receive product information by email -- otherwise NO.\nOBJECTIONS: a short comma-separated list of any objections raised (e.g. "already have a website, no time") -- otherwise "none".\nQUESTIONS: a short comma-separated list of questions the prospect asked -- otherwise "none".\nAPPOINTMENT: YES only if the prospect clearly agreed to a specific day/time for Mariska to call -- otherwise NO.\nWHEN: the agreed day/time in their own words if APPOINTMENT is YES -- otherwise "none".`;
      const ans = await askAI(brainFor(s, "sebastien"), "You read call transcripts and write short, accurate, factual notes in exactly the reply format given. You never invent anything the transcript doesn't support.", [{ role: "user", content: ask }], 400);
      const out = String((ans && ans.text) || "").trim();
      const grab = (label) => { const m = out.match(new RegExp(label + ":\\s*([\\s\\S]*?)(?:\\n[A-Z]+:|$)", "i")); return m ? m[1].trim() : ""; };
      noteText = grab("NOTE").replace(/\n+/g, " ").slice(0, 900) || "Spoke with the prospect; see call recording for details.";
      emailCaptured = grab("EMAIL").replace(/^none$/i, "");
      permission = /^yes$/i.test(grab("PERMISSION"));
      objections = grab("OBJECTIONS").replace(/^none$/i, "");
      questions = grab("QUESTIONS").replace(/^none$/i, "");
      appointmentAgreed = /^yes$/i.test(grab("APPOINTMENT"));
      appointmentWhen = grab("WHEN").replace(/^none$/i, "");
    } catch (e) { noteText = "Spoke with the prospect (AI summary unavailable); see call recording for details."; }

    // Tania, Dec 5 2026: "Rebecca must never mark an appointment as confirmed unless the prospect has agreed
    // to an available date and time" -- the AI's read of the transcript is an interest/agreement signal only,
    // never the authoritative record. Same confirmedAppointment() check jonathan-after-call.mjs uses against
    // the real `bookings` list, reused here rather than re-implemented.
    const confirmed = appointmentAgreed ? await confirmedAppointment(store, lead ? lead.id : "", phone, call.start_time || call.created_at || since) : null;

    let wpNote = "not matched to a WorkPilot lead by phone -- no profile note could be written";
    if (lead) {
      try {
        const tagParts = [campaignLabel, noteText, emailCaptured ? "Email: " + emailCaptured : "", objections ? "Objections: " + objections : "", questions ? "Questions: " + questions : "", confirmed ? "Appointment confirmed with Mariska " + ptDate(confirmed.start) : appointmentAgreed ? "Appointment agreed (" + appointmentWhen + "), not yet confirmed on calendar" : "No appointment"].filter(Boolean);
        const r1 = await queueSebastienAction("comment", { leadId: lead.id, text: "Rebecca's call: " + tagParts.join(" -- "), tag: "note", __by: "linda" });
        wpNote = r1 && r1.ok ? "note added to lead #" + lead.id : "note failed: " + ((r1 && r1.error) || "unknown error");
      } catch (e) { wpNote = "couldn't write to WorkPilot: " + String((e && e.message) || e).slice(0, 140); }
    }

    // ---------- Mariska's briefing: only once there's an actual confirmed appointment, per CEO rule #7/#8 ----------
    if (confirmed) {
      try {
        await addMessages("mariska", [{ role: "user", kind: "handoff", from: "rebecca", text:
          "📨 From Rebecca (automatic -- appointment booked):\n\n" + (lead ? (lead.business || lead.name) : pretty(phone)) + " · " + pretty(phone) +
          "\n🧡 Campaign: " + campaignLabel + "\n📅 Confirmed: " + ptDate(confirmed.start) +
          "\n\n**Call notes:** " + noteText +
          (emailCaptured ? "\n**Email:** " + emailCaptured + (permission ? " (permission given to send info)" : "") : "") +
          (objections ? "\n**Objections raised:** " + objections : "") +
          (questions ? "\n**Questions asked:** " + questions : "") +
          "\n\n_" + wpNote + "_\n\nFull call recording and transcript are in Voice Studio under Rebecca's calls." }]);
      } catch (e) {}
    } else {
      try {
        await addMessages("mariska", [{ role: "user", kind: "handoff", from: "rebecca", text:
          "📨 From Rebecca (automatic -- call report, no confirmed appointment yet):\n\n" + (lead ? (lead.business || lead.name) : pretty(phone)) + " · " + pretty(phone) +
          "\n🔹 Campaign: " + campaignLabel + (appointmentAgreed ? "\n⏳ Prospect agreed to a time (" + appointmentWhen + ") -- not yet confirmed on the calendar, needs follow-up to lock it in" : "") +
          "\n\n**Call notes:** " + noteText +
          (emailCaptured ? "\n**Email:** " + emailCaptured + (permission ? " (permission given to send info)" : " (no permission confirmed -- do not send unsolicited)") : "") +
          (objections ? "\n**Objections raised:** " + objections : "") +
          (questions ? "\n**Questions asked:** " + questions : "") +
          "\n\n_" + wpNote + "_" }]);
      } catch (e) {}
    }
  }

  if (changed) await store.setJSON("rebecca-reported", [...reported].slice(-500));
  return new Response("ok");
};
