// Jonathan after-call processing: after each of his real compliance callback calls (booked by Rachel, Jenna
// or Mariska, dialed by alek-callbacks.mjs), this adds the one note on that prospect's WorkPilot profile Tania
// asked for, flags the lead hot/orange if -- and only if -- they asked for an appointment with Tania directly,
// and tells Mariska what happened, the same way Rachel's own follow-up calls already do (rachel-followups.mjs).
// When his whole currently-booked queue is empty (nothing left scheduled), it tells Mariska once that he's
// caught up, even if that queue took 3-5 days to clear, exactly as Tania asked for on Dec 3 2026.
//
// Tania, Dec 3 2026, her exact words: "jonathan talked to the prospect leads turn orange and he let's mariska
// know when all of them were contacted even if it takes 3 to 5 days when he is done completely with all of
// them he lets mariska know as he is turning my leads orange to call he needs to add a note for each prospect
// he spoke to that i can see in their profile."
//
// Cost note (CLAUDE.md rule: tell Tania the per-week invocation cost before adding a scheduled function):
// every 15 minutes, 13-23 UTC + 0 UTC (matches alek-callbacks.mjs's own calling window), Mon-Fri only =
// 48 runs/day x 5 = 240 runs/week. Each run is a single cheap Blobs read when nothing of his is due to be
// reported (the common case) -- real work (a Cartesia read + one short AI classification + a couple of Blobs
// writes) only happens on the runs where one of his calls has actually just finished.
import { getStore } from "@netlify/blobs";
import { addMessages, getSettings, askAI, brainFor, teamStore, queueSebastienAction } from "../lib/team.mjs";
import { setWorkflowStatus } from "../lib/workpilot-workflow-status.mjs";
import { mergePatchesById } from "../lib/callback-dedupe.mjs";

export const config = { schedule: "*/15 13-23,0 * * 1-5" };
const API = "https://api.cartesia.ai";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
const d10 = (v) => String(v || "").replace(/\D/g, "").slice(-10);
const pretty = (p) => { const d = d10(p); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(p || "unknown"); };

// CEO's correction, Dec 4 2026, her exact words: "Orange must mean a confirmed CEO appointment, not simply an
// interested prospect." Jonathan has no live tool to book Tania's calendar during this call -- the only
// authoritative record of a REAL confirmed appointment is the shared `bookings` list that voice-tools.mjs's
// own `book` action writes to (the same record every other part of this codebase treats as "it's actually on
// her calendar"). So instead of trusting the AI's read of the prospect's INTENT on the transcript, this looks
// for an actual booking tied to this lead (by id, falling back to phone), timestamped at or after this call
// was placed -- i.e. one that resulted from this very conversation, never a stale older one (such as the
// original onboarding slot that put Jonathan on the calendar in the first place).
export async function confirmedAppointment(store, leadId, phone, sinceIso) {
  try {
    const bookings = (await store.get("bookings", { type: "json" })) || [];
    const since = Date.parse(sinceIso || 0) || 0;
    return bookings.find((bk) => ((leadId && bk.leadId === leadId) || d10(bk.phone) === d10(phone)) && (bk.at || 0) >= since) || null;
  } catch (e) { return null; }
}
const ptDate = (iso) => { try { return new Date(iso).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT"; } catch (e) { return "soon"; } };

export default async () => {
  if (!process.env.CARTESIA_API_KEY) return new Response("no key");
  const store = getStore({ name: "voice-studio", consistency: "strong" });
  const list = (await store.get("callbacks", { type: "json" })) || [];

  // ---------- Part 1: report every finished call of his that hasn't been written up yet ----------
  const todo = list.filter((c) => c.agent === "jonathan" && c.status === "called" && c.callId && !c.jreportedAt && Date.now() - Date.parse(c.calledAt || 0) > 3 * 60e3).slice(0, 4);
  let changed = false;
  if (todo.length) {
    const st = teamStore();
    const snap = (await st.get("wp-snapshot", { type: "json" })) || { leads: [], manual: [] };
    const allLeads = [...(snap.manual || []), ...(snap.leads || [])];
    const s = await getSettings();
    for (const c of todo) {
      let call = {};
      try { const r = await fetch(API + "/agents/calls/" + encodeURIComponent(c.callId), { headers: { Authorization: "Bearer " + process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ } }); call = await r.json().catch(() => ({})); } catch (e) { continue; }
      const done = call.end_time || call.ended_at || /complet|ended|failed|cancel|no.?answer|busy/i.test(String(call.status || ""));
      if (!done && Date.now() - Date.parse(c.calledAt) < 30 * 60e3) continue; // still in progress -- try again next run
      changed = true;
      const tr = (Array.isArray(call.transcript) ? call.transcript : []).filter((t) => t && (t.text || t.content));
      const said = tr.filter((t) => t.role === "user").map((t) => String(t.text || t.content || "").trim()).join(" ");
      const reason = String(call.end_reason || call.endReason || call.status || "").replace(/_/g, " ");
      const lines = tr.map((t) => (t.role === "user" ? "Them: " : "Jonathan: ") + String(t.text || t.content || "").trim()).join("\n").slice(0, 6000);
      const summary = String(call.summary || "").trim();

      if (!said.trim()) {
        // Voicemail / no answer / hang-up before he could speak to anyone -- nothing to put on the prospect's
        // profile (there was no actual conversation), but Mariska still hears about the attempt.
        const outcome = /voicemail/i.test(reason) ? "📭 Voicemail (no message left)" : "📵 No one picked up (" + (reason || "no answer") + ")";
        // Tania, Dec 6 2026: no per-call Mariska ping any more ("so will jonathan [notify only when done with
        // all of them]") -- superseding the per-attempt message that used to be right here. This attempt still
        // counts toward Part 2's whole-queue-done tally below; nothing else needs to hear about it individually.
        c.jreportedAt = new Date().toISOString(); c.jnote = "no answer"; continue;
      }

      // A real conversation happened. Ask for a plain written note (for the lead's profile) and a hot/not
      // judgment, in one pass, from a narrow, isolated prompt -- never his own standing team-brain system
      // prompt, so nothing about how he reports to Mariska or flags leads can leak into what's written here.
      let noteText = "", hot = false, hotWhy = "";
      try {
        const ask = `Read this real phone call Jonathan (WebSwan's Compliance Intelligence Director) made to a prospect about their website compliance review, and the findings he was calling about.\nWhat was already known going in: ${c.script || "(nothing on file)"}\n\nTRANSCRIPT:\n${lines || "(empty)"}\n\nReply with exactly two lines, nothing else:\nNOTE: a short, factual, plain-English note (2-4 sentences) on what was actually discussed and any outcome -- for the prospect's CRM profile. Never invent anything not in the transcript.\nHOT: YES only if the prospect clearly and explicitly asked to speak with Tania herself or asked for an appointment with her directly (not just general interest in working with WebSwan) -- otherwise NO. If YES, add one trailing clause saying why.`;
        const ans = await askAI(brainFor(s, "sebastien"), "You read call transcripts and write short, accurate, factual notes. You never add opinions, never invent anything the transcript doesn't support, and you follow the exact reply format you're given.", [{ role: "user", content: ask }], 400);
        const out = String((ans && ans.text) || "").trim();
        const nm = out.match(/NOTE:\s*([\s\S]*?)(?:\n\s*HOT:|$)/i), hm = out.match(/HOT:\s*(YES|NO)\b([\s\S]*)/i);
        noteText = (nm ? nm[1] : out).replace(/\n+/g, " ").trim().slice(0, 900) || (summary || "Spoke with the prospect; see call recording for details.");
        hot = !!(hm && /^YES$/i.test(hm[1]));
        hotWhy = hot && hm ? hm[2].replace(/^[,:\s-]+/, "").trim().slice(0, 300) : "";
      } catch (e) { noteText = summary || "Spoke with the prospect (AI summary unavailable); see call recording for details."; }

      // Match this call back to a real WorkPilot lead by phone, exactly like Rachel's own booking lookup does.
      const lead = allLeads.find((l) => l.phone && d10(l.phone) === d10(c.phone));
      // CEO's correction, Dec 4 2026: asking for Tania (hot=YES) is only an INTEREST signal read off the
      // transcript -- it is never, by itself, a confirmed appointment. Check the one authoritative booking
      // record (see confirmedAppointment above) before this can ever become orange.
      const confirmed = hot ? await confirmedAppointment(store, lead ? lead.id : "", c.phone, c.calledAt) : null;
      let wpNote = "not matched to a WorkPilot lead by phone -- no profile note or flag could be written";
      if (lead) {
        try {
          // CSO's item 7, Dec 6 2026, her exact want: "Jonathan's recordings accessible from WorkPilot prospect
          // records (same identifiers across repos)." WorkPilot's own listen button (daily-task/index.html's
          // tmCallId()) already parses "Call ID <id>" straight out of a lead's comment text -- this is the
          // existing identifier/architecture Gips asked to reuse, not a new mechanism. c.callId is the exact id
          // this same call was just read back from Cartesia by, above, so it's guaranteed to resolve.
          const r1 = await queueSebastienAction("comment", { leadId: lead.id, text: "Jonathan's call note: " + noteText + (c.callId ? " (Call ID " + c.callId + ")" : ""), tag: "note", __by: "linda" });
          wpNote = r1 && r1.ok ? "note added to lead #" + lead.id : "note failed: " + ((r1 && r1.error) || "unknown error");
          if (!hot) { try { await queueSebastienAction("comment", { leadId: lead.id, text: "Jonathan finished: no appointment with Tania was set. Next action: standard follow-up cadence.", tag: "nobook", __by: "linda" }); } catch (e) {} }
          if (hot) {
            const r2 = await queueSebastienAction("comment", { leadId: lead.id, text: "Asked for an appointment with Tania directly" + (hotWhy ? ": " + hotWhy : "") + (confirmed ? " -- confirmed on her calendar." : " -- not yet confirmed on her calendar."), tag: confirmed ? "hot" : "nobook", __by: "linda" });
            wpNote += r2 && r2.ok ? (confirmed ? " · flagged hot/orange" : " · flagged hot, not yet confirmed") : " · hot flag failed: " + ((r2 && r2.error) || "unknown error");
          }
          // CEO's operating vision, Dec 4, CORRECTED the same day per her own review: "Orange must mean a
          // confirmed CEO appointment, not simply an interested prospect. If a prospect expresses interest but
          // has not confirmed an appointment, Jonathan must continue the appropriate appointment setting
          // workflow. Also, charcoal gray must not automatically terminate all future opportunities. Record the
          // actual reason, next action, and callback date where appropriate." So: orange fires ONLY when
          // `confirmed` (an actual booking record) exists. Every other outcome -- hot-but-unconfirmed, or not
          // hot at all -- stays charcoal-gray, but always carries a real next action and a callback date, never
          // a bare label. Own try/catch, same as every other workflowStatus call, so it can never affect the
          // note/flag above. NOTE for the CEO: Jonathan currently has no live tool to book an appointment on
          // your calendar during this call, so orange cannot fire automatically from this path yet -- a hot
          // lead stays charcoal-gray (with the next action spelled out) until you confirm a time yourself
          // (today's existing manual status override), or until that booking capability gets built.
          try {
            if (confirmed) {
              await setWorkflowStatus(lead.id, "orange", { reason: "auto: a confirmed appointment with Tania is on her calendar (booked " + ptDate(confirmed.start) + ")" + (hotWhy ? " -- " + hotWhy : "") });
            } else if (hot) {
              const cb = new Date(Date.now() + 24 * 3600e3).toISOString();
              await setWorkflowStatus(lead.id, "charcoal-gray", { reason: "auto: asked for an appointment with Tania directly during Jonathan's call" + (hotWhy ? " (" + hotWhy + ")" : "") + " -- not yet confirmed on her calendar. Next action: CEO (or Mariska on her behalf) follows up to lock a specific date/time. Callback by " + ptDate(cb) + "." });
            } else {
              const cb = new Date(Date.now() + 7 * 24 * 3600e3).toISOString();
              await setWorkflowStatus(lead.id, "charcoal-gray", { reason: "auto: Jonathan completed the consultation call; no appointment with Tania was requested -- " + noteText.slice(0, 260) + ". Next action: standard follow-up cadence. Callback by " + ptDate(cb) + "." });
            }
          } catch (e3) {}
        } catch (e) { wpNote = "couldn't write to WorkPilot: " + String(e.message || e).slice(0, 140); }
      }

      // Tania, Dec 6 2026: same as the voicemail branch above -- no per-call Mariska ping any more. The profile
      // note and hot flag were already written to WorkPilot above regardless (wpNote tracks that outcome for
      // the catch block only); only the individual Mariska message is gone, folded into Part 2's single
      // whole-queue-done message below instead.
      c.jreportedAt = new Date().toISOString(); c.jnote = noteText.slice(0, 200); c.jhot = hot;
    }
  }

  // ---------- Part 2: once his whole currently-booked queue is empty, tell Mariska he's caught up ----------
  // Tania: "even if it takes 3 to 5 days... when he is done completely with all of them he lets mariska know."
  const remaining = list.filter((c) => c.agent === "jonathan" && c.status === "scheduled").length;
  const everHadAny = list.some((c) => c.agent === "jonathan");
  const flagKey = "jon-all-done-notified";
  const flag = await store.get(flagKey);
  if (remaining === 0 && everHadAny && flag !== "1") {
    try { await addMessages("mariska", [{ role: "user", kind: "handoff", from: "jonathan", text: "📨 From Jonathan (automatic): I've now contacted everyone currently booked for a compliance review -- nothing left waiting in my queue." }]); } catch (e) {}
    await store.set(flagKey, "1");
  } else if (remaining > 0 && flag === "1") {
    await store.set(flagKey, "0");
  }

  // ---------- Part 3: consolidated weekly report, restored Dec 17 2026 per Tania's own decision ----------
  // Her exact want (this window): "at the end of the week he gives the week call report to mariska not every
  // day ... fridays he tells mariska from monday to friday after the last call this is what happened." This
  // was removed Dec 6 2026 alongside the per-call pings (she only wanted per-call batching gone, not this) --
  // she's asked for it back, Part 2 above stays exactly as is. Fires after his FINAL scheduled consultation of
  // the CURRENT week (Mon-Sun PT) -- whichever weekday that lands on -- never waits on a booking that's
  // actually in a future week, and never duplicates. Different from Part 2 on purpose: Part 2 waits for his
  // ENTIRE queue (which can span 3-5 days and any future week) to empty; this only looks at THIS week's calls,
  // so a lead already booked for next week can never hold up this week's summary.
  try {
    const weekKey = mondayKeyPT(new Date());
    const inThisWeek = (c) => { const t = Date.parse(c.callAt || c.calledAt || 0); return t && mondayKeyPT(new Date(t)) === weekKey; };
    const thisWeeksJon = list.filter((c) => c.agent === "jonathan" && inThisWeek(c));
    const stillScheduled = thisWeeksJon.filter((c) => c.status === "scheduled").length;
    const flagKey2 = "jon-weekly-report-" + weekKey;
    const already2 = (await store.get(flagKey2)) === "1";
    if (thisWeeksJon.length && stillScheduled === 0 && !already2) {
      const done = thisWeeksJon.filter((c) => c.status === "called");
      const orangeCount = done.filter((c) => c.jhot && c.jnote).length; // best-effort tally from what Part 1 already recorded
      const lines = done.map((c) => "- " + (c.business || c.name || pretty(c.phone)) + " · " + pretty(c.phone) + (c.jnote ? " -- " + c.jnote.slice(0, 120) : ""));
      try {
        await addMessages("mariska", [{ role: "user", kind: "handoff", from: "jonathan", text: "📨 From Jonathan (automatic -- weekly report): I've now completed every compliance consultation booked for this week (" + thisWeeksJon.length + " total" + (orangeCount ? ", " + orangeCount + " asked for an appointment with Tania directly" : "") + ").\n\n" + (lines.join("\n") || "(no detail on file)") }]);
      } catch (e) {}
      await store.set(flagKey2, "1");
    } else if (stillScheduled > 0 && already2) {
      await store.set(flagKey2, "0");
    }
  } catch (e) {}

  // Dec 7 2026: never overwrite the whole callbacks array with the copy read at the top (alek-callbacks.mjs and workpilot_call write it
  // too, and a stale whole-array write could resurrect a "scheduled" entry that was just dialed). Re-read and merge ONLY the fields
  // this run set, by id.
  if (changed) {
    const patches = new Map();
    for (const c of todo) if (c.jreportedAt) patches.set(c.id, { jreportedAt: c.jreportedAt, jnote: c.jnote, jhot: c.jhot });
    const fresh = (await store.get("callbacks", { type: "json" })) || [];
    await store.setJSON("callbacks", mergePatchesById(fresh, patches));
  }
  return new Response("ok");
};
// mondayKeyPT() -- the weekly-report date bucketing Part 3 above uses; removed Dec 6 2026 along with Part 3,
// restored Dec 17 2026 with it.
export function mondayKeyPT(d) {
  const pt = new Date(d.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  const day = pt.getDay(); // 0=Sun..6=Sat
  const back = day === 0 ? 6 : day - 1;
  pt.setDate(pt.getDate() - back);
  return pt.getFullYear() + "-" + String(pt.getMonth() + 1).padStart(2, "0") + "-" + String(pt.getDate()).padStart(2, "0");
}
