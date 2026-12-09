// Scheduled callback dispatcher. Originally "Alek's callback calendar" -- Tania/CSO, Dec 5 2026, her exact
// words: "Alexander Alec, the former floater, is retired... we're not bringing anybody out of retirement."
// The ACTIVE Alek (Aleksander Reid, team.mjs AGENTS.dispatch) is the WorkPilot concierge -- text-chat
// research and internal assistance only, never a phone agent, never assigned any telephone responsibility.
// This function keeps its filename, its schedule and its DNC/time-window safety rules (CLAUDE.md: it also
// carries Jonathan's and Jenna's real booked callbacks, so the schedule is never disabled), but it no
// longer resolves or dials an "alek" agent of any kind, and it never auto-dials a commercial appointment on
// Tania's behalf either (same CSO decision, exact words: "Rachel books, the CEO personally calls the
// prospect and closes the deal. Period."). Only Jenna's and Jonathan's callbacks are still auto-dialed here.
// Runs every 10 minutes on weekdays. Only calls 8 AM to 8 PM in the person's own time zone AND before 8 PM New York time (Tania, Nov 14; was 6 PM Nov 7),
// never on the Do Not Call list, and only when VOICE_CALLING_ENABLED is on.
import { callerAllowed } from "../lib/dialer-plan.mjs";
import { startWatch } from "../lib/call-watch.mjs";
import { leadMemoryText } from "../lib/lead-memory.mjs";
import { getStore } from "@netlify/blobs";
import { budgetGate, budgetRecord } from "../lib/budget.mjs";
import { STATE_TZ } from "../lib/cal.mjs";
import { appointmentSetAtPhrase, appointmentTimePhrase, jonathanHeadsUp } from "../lib/rachel-pipeline.mjs";
import { dedupeDueByPhone, dialedKey, dialedMarker, dialedTodayDecision, claimEntry, mergePatchesById } from "../lib/callback-dedupe.mjs";

// Tania, Nov 14: trimmed off Saturday (the internal rule below already rejected every Saturday wake-up anyway,
// so that was pure wasted credit) and the cron now stops waking at 8 PM Eastern instead of running past it.
export const config = { schedule: "*/10 13-23,0 * * 1-5" }; // Nov 16: every 10 min (was 5) to save credits
const API = "https://api.cartesia.ai";
const V_CREATE = process.env.CARTESIA_VERSION || "2026-03-01";
const e164 = (p) => { let d = String(p || "").replace(/\D/g, ""); if (d.length === 10) d = "1" + d; return /^1[2-9]\d{2}[2-9]\d{6}$/.test(d) ? "+" + d : ""; };
const localHour = (tz) => Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date()));

export default async () => {
  if (String(process.env.VOICE_CALLING_ENABLED || "").toLowerCase() !== "on" || !process.env.CARTESIA_API_KEY) return new Response("off");
  const store = getStore({ name: "voice-studio", consistency: "strong" });
  // Tania's hard rule (Nov 14, was 6 PM Nov 7): nothing goes out after 8 PM New York time, and never on weekends.
  { const nyH = localHour("America/New_York"), nyD = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date()); if (nyH >= 20 || nyD === "Sat" || nyD === "Sun") return new Response("after 8 PM New York time"); }
  const list = (await store.get("callbacks", { type: "json" })) || [];
  const due = list.filter((c) => c.status === "scheduled" && Date.parse(c.callAt) <= Date.now());
  if (!due.length) return new Response("nothing due");
  const ids = (await store.get("agent-ids", { type: "json" }).catch(() => null)) || {};
  const from = process.env.CARTESIA_ALEK_NUMBER_ID || String(process.env.CARTESIA_FROM_NUMBER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean)[0];
  if (!from) return new Response("No outbound caller ID connected");
  // Tania, Nov 12: Jenna (WebSwan Intelligence Director) is dialled from the same calendar, on her own line when CARTESIA_JENNA_NUMBER_ID is set.
  const jenna = process.env.CARTESIA_AGENT_JENNA || ids.jenna;
  const fromJenna = String(process.env.CARTESIA_JENNA_NUMBER_ID || "").trim() || from;
  // Tania, Nov 23 (title corrected Dec 5 2026): Jonathan (Compliance Intelligence Director, outbound-only)
  // calls back at the exact time Rachel or Jenna already booked with the prospect, going over that lead's
  // real audit findings. No dedicated number of his own yet -- he shares the general caller-ID pool.
  const jonathan = process.env.CARTESIA_AGENT_JONATHAN || ids.jonathan;
  // Tania/CSO, Dec 5 2026, final and explicit: commercial appointments (SwanDesk AI / The WebSwan / WebSwan
  // Media Network / website development) are never auto-dialed by any AI agent -- Tania calls these herself.
  // The Mariska-reusing-Rebecca's-line calling path that used to live here is permanently removed, not just
  // unassigned. A "rebecca"-tagged callback entry is left alone below, scheduled, for Tania to call herself.
  const dnc = (await store.get("dnc", { type: "json" })) || [];
  const silencedAgents = ((await store.get("queue", { type: "json" })) || {}).silencedAgents; // Tania, Nov 21: manual per-agent silence switch
  // Only Jenna's and Jonathan's callbacks are ever auto-dialed from this calendar. Everything else --
  // "rebecca"-tagged commercial appointments, any legacy "alek"-tagged entry, anything else -- is left
  // exactly as scheduled, untouched, with a clear note, for a human (Tania) to call personally.
  const DIALABLE = new Set(["jenna", "jonathan"]);
  // Dec 7 2026 (duplicate-call fix): every change this run makes is recorded as a per-id patch and merged into a FRESHLY
  // re-read callbacks list at the end, instead of overwriting the whole array with the copy read at the top (jonathan-after-call.mjs
  // and workpilot_call also write that list; a stale whole-array write used to resurrect "scheduled" entries and re-dial them).
  const patches = new Map();
  const patch = (c, fields) => { Object.assign(c, fields); patches.set(c.id, Object.assign(patches.get(c.id) || {}, fields)); };
  const persist = async () => { const fresh = (await store.get("callbacks", { type: "json" })) || []; await store.setJSON("callbacks", mergePatchesById(fresh, patches)); };
  for (const c of due) {
    if (DIALABLE.has(c.agent)) continue;
    if (c.agent === "rebecca") { if (!c.note) patch(c, { note: "commercial appointment -- Tania calls these personally, never auto-dialed" }); }
    else if (!c.note) patch(c, { note: "not an auto-dialed agent (Jenna/Jonathan only) -- left for a human to call" });
  }
  // Same agent + same number due twice (e.g. two WorkPilot pushes): only the oldest is dialed, the rest are marked skipped.
  const dialableDue = due.filter((c) => DIALABLE.has(c.agent) && callerAllowed(c.agent, silencedAgents));
  const { keep, dups } = dedupeDueByPhone(dialableDue);
  for (const d of dups) patch(d.entry, { status: "skipped", note: "duplicate of " + d.dupOf.id + " (same number, same agent) -- dialed once only" });
  // The day's "dialed-<day>" list is the same one voice-calls.mjs `start` and the auto-dialer use (plain E.164 numbers); this
  // function also writes an agent-scoped marker so a second call by the SAME agent to that number today is refused.
  const dKey = dialedKey(), dialed = (await store.get(dKey, { type: "json" })) || [];
  for (const c of keep.slice(0, 2)) { // Nov 16 plan: only Jenna/George call this week
    const to = e164(c.phone);
    if (!to) { patch(c, { status: "skipped", note: "invalid number" }); continue; }
    if (dnc.includes(to)) { patch(c, { status: "skipped", note: "Do Not Call" }); continue; }
    { const dd = dialedTodayDecision({ entry: c, list, dialed });
      if (dd === "dup") { patch(c, { status: "skipped", note: "already called today -- not dialed twice (set force:true on the entry to override)" }); continue; }
      if (dd === "wait") { if (c.note !== "waiting: already called today") patch(c, { note: "waiting: already called today" }); continue; } }
    const tz = STATE_TZ[c.state] || "America/Los_Angeles", h = localHour(tz);
    if (h < 8 || h >= 20) continue; // waits for 8 AM their time
    const g = await budgetGate(store, 1, 10);
    if (!g.ok) { patch(c, { note: "waiting: monthly call budget reached" }); continue; }
    const who = c.agent, aid = who === "jenna" ? jenna : jonathan;
    if (!aid) { patch(c, { status: "error", note: (who === "jenna" ? "Jenna" : "Jonathan") + " is not connected to Cartesia yet" }); continue; }
    const task = who === "jenna" ? `LEAD FROM TANIA. ${c.subject ? "Subject: " + c.subject + ". " : ""}${c.name ? "Ask for: " + c.name + ". " : ""}Her brief for this call: ${c.script}`.slice(0, 9000) /* Nov 16: room for an attached document */
      : ""; // Jonathan isn't floating/tasked -- he runs his own fixed script and reads {{findings}} directly, set below.
    // Jonathan's whole call is going over the real findings Rachel/Jenna entered when they booked this -- never "none listed" for him.
    let findings = who === "jonathan" ? (String(c.script || "").trim() || "none listed") : "none listed";
    // Tania, Dec 8 2026: JONATHAN'S SCRIPT title + a short factual heads-up on how Jenna's and Rebecca's calls went.
    if (who === "jonathan") {
      let heads = ""; try { heads = await jonathanHeadsUp(c.phone); } catch (e) {}
      findings = ((/^JONATHAN'S SCRIPT/.test(findings) ? findings : "JONATHAN'S SCRIPT (for Jonathan only: never read Rebecca's or Jenna's script to the prospect)\n" + findings) + (heads ? "\n\nHEADS-UP, HOW THE EARLIER CALLS WENT:\n" + heads : "")).slice(0, 6000);
    }
    // CEO, Dec 6 2026, her exact want: Jonathan confirms the person Rachel set the appointment with first, and
    // if they question it or don't recall, he tells them WHEN Rachel actually set it up (yesterday, last week,
    // whenever it really was) -- never a made-up timeframe. c.createdAt is the real moment Rachel's "book" tool
    // wrote this callback (voice-tools.mjs), so this is the true answer, not a guess.
    const appointmentSetAt = who === "jonathan" ? appointmentSetAtPhrase(c.createdAt) : "";
    // CTO/CSO directive, Dec 7 2026, real call review: Jonathan's opening must reference the EXISTING booked
    // appointment time itself ("I have an appointment to talk to Dr. Thomas today at 10 a.m."), not a vague
    // relative phrase about when it was booked (that's appointment_set_at above, a different fallback for a
    // different question). c.callAt is the real slot the prospect picked -- the ground truth for this.
    const appointmentTime = who === "jonathan" ? appointmentTimePhrase(c.callAt) : "";
    // Same directive, item #7: Jonathan kept asking for an email already captured at booking time because
    // nothing carried it through to him -- he has no "read the client profile" tool of his own. c.email is the
    // real address from voice-tools.mjs's "book" action (now also carried by the manual callback_add path).
    const leadEmail = who === "jonathan" ? (c.email || "") : "";
    // Claim the entry BEFORE the Cartesia POST: re-read the list, and only if this entry is still "scheduled" mark it "dialing" and
    // save. A second run (or a stale writer) that already took it makes this skip instead of dialing the same number again.
    { const fresh = (await store.get("callbacks", { type: "json" })) || []; const cl = claimEntry(fresh, c.id, new Date().toISOString());
      if (!cl.claimed) continue;
      await store.setJSON("callbacks", cl.list); c.status = "dialing"; patches.set(c.id, Object.assign(patches.get(c.id) || {}, { status: "dialing", dialingAt: new Date().toISOString() })); }
    try {
      const r = await fetch(API + "/agents/calls", { method: "POST", headers: { Authorization: "Bearer " + process.env.CARTESIA_API_KEY, "Cartesia-Version": V_CREATE, "Content-Type": "application/json" },
        body: JSON.stringify({ agent_id: aid, from_number_id: who === "jenna" ? fromJenna : from,
          outbound_calls: [{ to_number: to, metadata: { leadId: c.wpLeadId || c.id, lead: c.name || "", business: c.business || "", campaign: who === "jenna" ? "Jenna: lead from Tania" : "Jonathan: compliance review callback", by: "callback-calendar" },
            dynamic_variables: { lead_id: c.wpLeadId || c.id, lead_name: c.name || "", business: c.business || "", lead_state: c.state || "", website: c.website || "", findings, appointment_set_at: appointmentSetAt, appointment_time: appointmentTime, lead_email: leadEmail, lead_memory: await leadMemoryText(to), lead_language: c.lang === "es" ? "Latin American Spanish" : c.lang === "pt" ? "Brazilian Portuguese" : "English", call_mode: who === "jonathan" ? "standard" : "Floating: follow Tania's task below", task } }],
          ringing_timeout_seconds: 30, max_call_duration_minutes: 10 }) });
      const d = await r.json().catch(() => ({})); const c0 = (d.calls || [])[0] || {};
      if (!r.ok || !c0.agent_call_id) { patch(c, { status: "error", note: String(d.message || d.error || ("HTTP " + r.status)).slice(0, 160) }); await persist().catch(() => {}); continue; }
      // Record the result IMMEDIATELY (status "called" + the "dialed today" marker), before the budget / watch bookkeeping below, so a failure there can never leave this entry re-dialable.
      patch(c, { status: "called", callId: c0.agent_call_id, calledAt: new Date().toISOString(), note: "" });
      dialed.push(dialedMarker(who, to)); if (!dialed.includes(to)) dialed.push(to);
      await store.setJSON(dKey, [...new Set([...((await store.get(dKey, { type: "json" })) || []), ...dialed])]);
      await persist();
      await budgetRecord(store, { id: c0.agent_call_id, agent: who, by: "callback-calendar", maxMin: 10 }); await startWatch(c0.agent_call_id, who, to);
    } catch (e) { patch(c, { status: c.status === "called" ? "called" : "error", note: String(e.message || e).slice(0, 160) }); await persist().catch(() => {}); }
  }
  if (patches.size) await persist();
  return new Response("ok");
};
