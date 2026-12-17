// Rachel follow-up LIST (Tania, Dec 7 2026): when Tania emailed a report (compliance) or an offer (advertising, social
// media, AI receptionist, appointment setter) and the business hasn't booked yet, the follow-up sits in this list.
// Dec 8 2026: this run now also starts Rebecca's APPROVED compliance follow-ups automatically (autoDialRebecca below). Rachel's own outbound calling stays retired:
// (older note) this scheduled run no longer dials as Rachel -- Rachel's automatic outbound calling is retired ("rachelout" is on
// DIALER_OFF). Tania taps "Call now with Rebecca" on an item in Voice Studio (voice-calls.mjs action
// followup_call_rebecca), Rebecca makes the call with that follow-up's script as her brief and books the appointment
// herself. What this run still does: report how each already-called follow-up went (reportFinished) and post the
// all-done report (rachelAllDoneReport), plus the once-a-day reminder for follow-ups waiting on Tania's OK.
// Runs every 15 minutes on weekdays (unchanged cron -- not widened).
import { getStore } from "@netlify/blobs";
import { titleOf, ptTime } from "../lib/rachel-pipeline.mjs";
import { autoDialKey, pickAutoDial, isWaitError, REBECCA_AUTO_DIAL } from "../lib/rebecca-auto.mjs";
import { addMessages } from "../lib/team.mjs";

// Tania, Nov 14: the internal rule below already cuts calls off at 6 PM New York, so waking past that was
// pure wasted credit -- trimmed the cron window to stop at the same 6 PM Eastern cutoff.
export const config = { schedule: "0 13-22 * * 1-5" }; // Dec 8 2026 (Tania): hourly -- this run only reports finished follow-up calls and sends a daily reminder, it dials nothing
const API = "https://api.cartesia.ai";

export default async () => {
  if (String(process.env.VOICE_CALLING_ENABLED || "").toLowerCase() !== "on" || !process.env.CARTESIA_API_KEY) return new Response("off");
  const store = getStore({ name: "voice-studio", consistency: "strong" });
  const list = (await store.get("rachel-followups", { type: "json" })) || [];
  let dirty = await reportFinished(store, list); // Tania, Nov 24: Rachel posts how each call went in her chat; Dec 17 2026: also now pings Mariska per-call, immediately (see inside)
  // Tania, Dec 17 2026: the whole-queue-done rachelAllDoneReport() call that used to be right here is removed
  // -- she chose per-lead/immediate for Mariska's Rachel updates instead (the function below is kept, just
  // unused, in case that's ever wanted back).
  // Tania, Nov 24: Rachel dials ONLY scripts Tania approved in Rachel's chat (records from before this rule have no
  // "approved" field and keep working). Waiting ones get one reminder a day in Rachel's chat.
  const waiting = list.filter((c) => c.status === "scheduled" && c.approved === false && Date.parse(c.callAt) <= Date.now());
  const today = new Date().toISOString().slice(0, 10);
  const remind = waiting.filter((c) => c.notifiedAt && c.remindedOn !== today);
  if (remind.length) {
    try { await addMessages("rachel", [{ role: "agent", kind: "rachel_approval", text: "## ⏳ Waiting for your OK before I call\n" + remind.map((c) => "- " + titleOf(c)).join("\n") + "\n\nReply **OK** here to approve the script, then tap Call now with Rebecca in Voice Studio (or **skip** + the practice name)." }]); } catch (e) {}
    remind.forEach((c) => { c.remindedOn = today; }); dirty = true;
  }
  // Nothing is dialed from here any more (see the header). Persist only what the report/reminder steps changed.
  if (dirty) await store.setJSON("rachel-followups", list);
  // Tania, Dec 8 2026: Rebecca's approved compliance follow-ups now dial automatically (details and every safety gate: lib/rebecca-auto.mjs).
  // Runs AFTER the write above, and re-reads the list for every change, so it never overwrites what the call-start action saved.
  try { await autoDialRebecca(store); } catch (e) {}
  return new Response("ok");
};

async function autoDialRebecca(store) {
  if (!REBECCA_AUTO_DIAL) return; // Dec 10 2026: Rebecca is on-demand only
  const q = (await store.get("queue", { type: "json" })) || {};
  if (q.paused) return; // the Voice Studio dialer pause switch stops her too
  const due = pickAutoDial((await store.get("rachel-followups", { type: "json" })) || [], new Date());
  if (!due.length) return;
  const key = autoDialKey(); if (!key) return;
  const base = String(process.env.URL || "https://webswan-billing.netlify.app").replace(/\/$/, "");
  const patchRec = async (id, fields) => { const fresh = (await store.get("rachel-followups", { type: "json" })) || []; const r = fresh.find((x) => x.id === id); if (!r) return; Object.assign(r, fields); await store.setJSON("rachel-followups", fresh); };
  for (const c of due) {
    let msg = "", ok = false;
    try {
      const r = await fetch(base + "/.netlify/functions/voice-calls", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://webswan-billing.netlify.app", "x-rebecca-auto": key }, body: JSON.stringify({ action: "followup_call_rebecca", id: c.id }) });
      const d = await r.json().catch(() => ({})); ok = r.ok && !!d.callId; msg = String(d.error || (ok ? "" : "HTTP " + r.status)).slice(0, 200);
    } catch (e) { msg = String(e.message || e).slice(0, 200); }
    if (ok) await patchRec(c.id, { autoDialedAt: new Date().toISOString(), autoNote: "" }).catch(() => {}); // the call-start action already marked it called
    else if (isWaitError(msg)) await patchRec(c.id, { autoNote: "waiting: " + msg }).catch(() => {});
    else await patchRec(c.id, { autoTries: Number(c.autoTries || 0) + 1, autoTriedAt: new Date().toISOString(), autoNote: "auto-dial: " + msg }).catch(() => {});
  }
}

// After each of Rachel's follow-up calls ends, she posts the result in her AI Office chat for Tania.
async function reportFinished(store, list) {
  const todo = list.filter((c) => c.status === "called" && c.callId && !c.reportedAt && Date.now() - Date.parse(c.calledAt || 0) > 3 * 60e3).slice(0, 4);
  if (!todo.length) return false;
  const bookings = (await store.get("bookings", { type: "json" })) || [], d10 = (x) => String(x || "").replace(/\D/g, "").slice(-10);
  const cbs = (await store.get("callbacks", { type: "json" })) || [];
  const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
  let changed = false;
  for (const c of todo) {
    let call = {};
    try { const r = await fetch(API + "/agents/calls/" + encodeURIComponent(c.callId), { headers: { Authorization: "Bearer " + process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ } }); call = await r.json().catch(() => ({})); } catch (e) { continue; }
    const done = call.end_time || call.ended_at || /complet|ended|failed|cancel|no.?answer|busy/i.test(String(call.status || ""));
    if (!done && Date.now() - Date.parse(c.calledAt) < 30 * 60e3) continue;
    const tr = (Array.isArray(call.transcript) ? call.transcript : []).filter((t) => t && (t.text || t.content)).map((t) => (t.role === "user" ? "Them" : c.caller === "rebecca" ? "Rebecca" : "Rachel") + ": " + String(t.text || t.content).trim());
    const reason = String(call.end_reason || call.endReason || call.status || "").replace(/_/g, " ");
    const humans = tr.filter((l) => l.startsWith("Them")).length;
    const booked = bookings.find((x) => Date.parse(x.at) >= Date.parse(c.calledAt) && d10(x.phone) === d10(c.phone));
    const jon = cbs.find((x) => x.agent === "jonathan" && x.status === "scheduled" && d10(x.phone) === d10(c.phone));
    const outcome = booked ? "📅 **Booked** " + ptTime(booked.start) + (jon ? " · Jonathan is scheduled to call them" : "")
      : /voicemail/i.test(reason) ? "📭 Voicemail (I didn't leave a message)" : !humans ? "📵 No one picked up (" + (reason || "no answer") + ")" : "💬 Talked, no appointment yet";
    const summary = String(call.summary || "").trim();
    const text = "## 📞 Call report\n" + titleOf(c) + " · " + c.phone + "\n" + outcome + (summary ? "\n\n**Summary:** " + summary.slice(0, 700) : "") + (humans ? "\n\n**Last lines:**\n" + tr.slice(-6).join("\n").slice(0, 900) : "");
    try { await addMessages("rachel", [{ role: "agent", kind: "rachel_report", text }]); c.reportedAt = new Date().toISOString(); c.outcome = outcome.replace(/\*\*/g, ""); changed = true; } catch (e) {}
    // Tania, Dec 17 2026, her exact words: "rebecca is suppose to have the green check mark/done notification
    // to make her calls the next day and push them to jonathan once that is done she tells mariska all call
    // made pushed to jonathan" -- per-lead/immediate, not batched (she chose this over the Dec 6 whole-queue-
    // done version below, which is no longer called from the default export -- see there). New message (no
    // historical per-call precedent existed for Rachel; modeled on Sebastien/Eva's restored per-lead pings).
    try { await addMessages("mariska", [{ role: "user", kind: "handoff", from: "rachel", text: "\ud83d\udce8 From Rachel (automatic -- call made): " + titleOf(c) + " \u00b7 " + c.phone + " \u2014 " + outcome.replace(/\*\*/g, "") + (jon ? ". Pushed to Jonathan." : ".") }]); } catch (e) {}
    // CSO's item 4, Dec 6 2026: Jonathan's own appointment-receipt acknowledgment -- fires right here, per
    // appointment, the moment this specific call is confirmed to have put one on his calendar. Never batched
    // or delayed behind the Mariska summary below (her exact words: "without delaying ... Jonathan's receipt
    // of confirmed appointments") -- this is its own message, own try/catch, sent immediately.
    if (booked && jon) {
      try { await addMessages("linda", [{ role: "user", kind: "handoff", from: "rachel", text: "\ud83d\udce8 From Rachel (automatic -- appointment received): " + titleOf(c) + " \u00b7 " + c.phone + " booked for " + ptTime(booked.start) + ". Ready for your calendar pickup." }]); } catch (e) {}
    }
  }
  // CSO's correction, Dec 6 2026: her exact distinction -- a dispatcher RUN (this function, every 15 min,
  // up to 4 calls) is not the same thing as Rachel's ASSIGNED CALLING BATCH (everything due a given calling
  // day, which can take several runs to clear). Mariska's consolidated report now happens once per day's
  // batch, not once per run -- see rachelDailyBatchReport() below, called from the default export after this
  // function returns. Nothing here sends Mariska a per-run message any more; Rachel's own chat log above
  // (per-call, her real work record) and Jonathan's appointment receipt above (per-appointment, immediate)
  // are both untouched.
  return changed;
}
// Tania, Dec 6 2026 (superseding the per-day-batch correction from earlier the same day), her exact words:
// "i don't want one by one notification the full task all prospect ... rachel will notify when she is done
// with all calls" -- same whole-queue-done pattern as Sebastien, Eva and Jonathan (who already had it).
// Fires once nothing in her WHOLE followups list is still "scheduled" (not just today's), using each item's
// own c.outcome that reportFinished() already wrote. Reopens if a new/rescheduled item lands after the
// report already went out, so a later batch still gets its own real completion message.
export async function rachelAllDoneReport(store, list) {
  const mine = list.filter((c) => c.callAt); // every followup this dispatcher is responsible for
  const stillPending = mine.some((c) => c.status === "scheduled");
  const reported = mine.filter((c) => c.status === "called" && c.reportedAt);
  const flagKey = "rachel-all-done-notified";
  const flag = await store.get(flagKey);
  if (!stillPending && reported.length && flag !== "1") {
    const lines = reported.map((c) => "- " + titleOf(c) + " \u00b7 " + c.phone + " \u2014 " + (c.outcome || "no outcome on file"));
    try {
      await addMessages("mariska", [{ role: "user", kind: "handoff", from: "rachel", text: "\ud83d\udce8 From Rachel (automatic): I'm done with every call you sent me -- " + reported.length + " total.\n\n" + lines.join("\n") }]);
    } catch (e) {}
    await store.set(flagKey, "1");
  } else if (stillPending && flag === "1") {
    await store.set(flagKey, "0");
  }
}
