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

export const config = { schedule: "*/15 13-23,0 * * 1-5" };
const API = "https://api.cartesia.ai";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
const d10 = (v) => String(v || "").replace(/\D/g, "").slice(-10);
const pretty = (p) => { const d = d10(p); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(p || "unknown"); };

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
        try { await addMessages("mariska", [{ role: "user", kind: "handoff", from: "jonathan", text: "📨 From Jonathan (automatic -- call attempt):\n\n" + (c.business || c.name || pretty(c.phone)) + " · " + pretty(c.phone) + "\n" + outcome }]); } catch (e) {}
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
      let wpNote = "not matched to a WorkPilot lead by phone -- no profile note or flag could be written";
      if (lead) {
        try {
          const r1 = await queueSebastienAction("comment", { leadId: lead.id, text: "Jonathan's call note: " + noteText, tag: "note", __by: "linda" });
          wpNote = r1 && r1.ok ? "note added to lead #" + lead.id : "note failed: " + ((r1 && r1.error) || "unknown error");
          if (hot) {
            const r2 = await queueSebastienAction("comment", { leadId: lead.id, text: "Asked for an appointment with Tania directly" + (hotWhy ? ": " + hotWhy : "") + ".", tag: "hot", __by: "linda" });
            wpNote += r2 && r2.ok ? " · flagged hot/orange" : " · hot flag failed: " + ((r2 && r2.error) || "unknown error");
          }
          // CEO's operating vision, Dec 4: "Light green. Jonathan, conduct the compliance consultation...
          // Secure the CEO appointment. Orange, hot lead CEO appointment confirmed... Charcoal gray CEO
          // appointment not secured. Document reason and next action." This call's own hot/not-hot outcome
          // IS that documented reason, so the centralized status advances the instant it's known -- its own
          // try/catch, same as every other workflowStatus call, so it can never affect the note/flag above.
          try {
            if (hot) {
              await setWorkflowStatus(lead.id, "orange", { reason: "auto: asked for an appointment with Tania directly during Jonathan's consultation call" + (hotWhy ? " (" + hotWhy + ")" : "") });
            } else {
              await setWorkflowStatus(lead.id, "charcoal-gray", { reason: "auto: Jonathan completed the consultation call; no appointment with Tania was requested -- " + noteText.slice(0, 300) });
            }
          } catch (e3) {}
        } catch (e) { wpNote = "couldn't write to WorkPilot: " + String(e.message || e).slice(0, 140); }
      }

      const outcomeLine = hot ? "🧡 **They asked for Tania directly** -- flagged hot/orange" + (hotWhy ? ": " + hotWhy : "") : "💬 Talked -- no request for Tania directly";
      try {
        await addMessages("mariska", [{ role: "user", kind: "handoff", from: "jonathan", text:
          "📨 From Jonathan (automatic -- call report):\n\n" + (c.business || c.name || pretty(c.phone)) + " · " + pretty(c.phone) + "\n" + outcomeLine +
          "\n\n**Note on their profile:** " + noteText + "\n\n_" + wpNote + "_" }]);
      } catch (e) {}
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

  if (changed) await store.setJSON("callbacks", list);
  return new Response("ok");
};
