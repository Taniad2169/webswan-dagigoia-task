// WebSwan Voice Studio auto-dialer: runs every minute on Netlify and dials the next lead in the queue.
// It only dials when ALL of these are true:
//   - VOICE_CALLING_ENABLED = on, the Cartesia key, an agent ID and at least one caller-ID number are set
//   - the queue is not paused (the Voice Studio kill switch pauses it too)
//   - today and now are inside the auto-dial schedule (days + start/end time, Eastern Time by default)
//   - it is business hours in the LEAD's own time zone (9 AM to 5 PM, stricter in some states)
//   - the number is valid, not on the Do Not Call list, not already called today, and the daily cap per number isn't reached
// The queue and settings are saved by Voice Studio through the voice-calls function (Netlify Blobs store "voice-studio").
import { startWatch } from "../lib/call-watch.mjs";
import { getLeadMemory, getIdentityMemory, isDuplicateContact, isRepeatColdCall, NO_MEMORY } from "../lib/lead-memory.mjs";
import { jennaLeadFitsNow, DIALER_PLAN, STANDING_PLAN, planActive, standingPlanDayActive, planCallerFor, planWindow, planCap, planTaskFor, agentSilencedToday, dialerBlackoutActive, dialerOff, seasonalOff, AUTHORIZED_INDUSTRY, PROHIBITED_INDUSTRY, COMPLIANCE_CALLERS, industryCheck } from "../lib/dialer-plan.mjs";
import { rebeccaCanDial, campaignScriptFor, rebeccaCanDialWithBrief, rebeccaBriefOk } from "../lib/rebecca-campaigns.mjs";
import { GEORGE_SPANISH_SCRIPT } from "../lib/call-scripts.mjs";
import { getStore } from "@netlify/blobs";
import { tempOnCall } from "../lib/temp-instructions.mjs";
import { budgetGate, budgetRecord } from "../lib/budget.mjs";

// Wakes every 2 minutes 12-23,0 UTC, Mon-Thu only -- no outbound calling Fri/Sat/Sun.
// The schedule saved in Voice Studio (days + up to two windows, in Tania's chosen time zone) narrows it to the exact days and hours;
// that schedule is already set to Mon-Thu only, so this outer cron just stops wasting wake-ups on days it would reject anyway.
// (Before Nov 7 this was Tue-Fri UTC, so a Monday checked in the schedule never dialed.)
// Tania, Nov 12: was every minute, which woke this function ~5,000 times a week and was the single biggest
// consumer of her Netlify credits. Every 2 minutes costs her nothing: each campaign is capped at perWindow
// calls per window (12), and a 2-hour window still gives 60 runs to reach that cap.
// Tania, Nov 14 (8pm cutoff): trimmed the end of the window from ~9 PM to 8 PM Eastern, the team's new standard stop time.
// Tania, Nov 14 (no Friday calling): dropped Friday too -- the dialer only runs Mon-Thu now; Rachel's own
// follow-up/after-call sweeps are separate and still run through Friday until 6 PM (see rachel-after-call.mjs, rachel-followups.mjs).
// The ACTUAL dialing days/hours still come from the schedule saved in Voice Studio (settings.days/start/end) --
// this cron is only the outer wake-up window, so check that saved schedule too if these hours change again.
// Tania, Nov 16: dialing window is 7am-2pm Pacific, Mon-Thu -- only wake inside it (14-21 UTC covers both PST and PDT).
// Tania, Dec 1 2026 ("turn on every morning at 6:30am pacific to make sure it will kick at 7 am and goes off at
// 3pm ... nothing is leaking credit every 2 3 5 or 15 minutes on netlify"): the outer wake-up window is now her
// stated envelope, and ONLY on days a campaign actually runs. Two changes from the old "*/2 14-21 * * 1-4":
//   - Days stay 1-4 (Mon-Thu). Tania, Dec 1: "we call on mondays too boo" -- so Monday is a real calling day
//     and STANDING_PLAN_DAYS now includes mon to match. Wake-ups only ever happen on days the plan can dial.
//   - Hours 14-21 -> 14-22 UTC, so the window reaches her 3 PM Pacific stop instead of quitting at ~2 PM.
// In Pacific Standard Time 14-22 UTC is 6:00 AM - 2:59 PM, so it is awake and warm well before her 7 AM kick-off
// and stops by 3 PM, exactly as asked. (It starts at 6:00 rather than 6:30 because cron only takes whole hours
// here; half an hour of idle wake-ups is the cheapest way to guarantee the 7 AM start never slips.)
// WHAT ACTUALLY DIALS inside that envelope is still narrower and is NOT set here: STANDING_PLAN's windows
// (07:00-08:30 and 08:30-10:00 Pacific, George + Jenna, 25 leads each per window) decide it. Between 10 AM and
// 3 PM this function wakes, finds no open plan window, and returns immediately without calling Cartesia -- the
// cheapest possible invocation. If Tania wants that stretch to stop costing wake-ups entirely, either widen
// those windows in dialer-plan.mjs so the hours get used, or pull this back to "*/2 14-18 * * 2-4".
// Tania, Dec 24 2026 ("slow it down", then chose "keep 2 minutes, shorten the hours to 6am-10am PT"): nobody is dialing right now
// (George is off for good, Jenna is on seasonal leave until Jan 7 2027), so wake-ups from 10 AM to 3 PM only returned immediately.
// Hours 14-17 UTC = 6:00-9:58 AM Pacific (PST; 7:00-10:58 AM in PDT), which still covers STANDING_PLAN's 07:00-10:00 windows. The 2-minute
// cadence is kept ON PURPOSE: the pacing and perWindow caps assume it, and Rebecca's tap-Go calls go out through this queue.
// Cost: about 1,080 wake-ups a week before, about 480 now. TO RESTORE the old 3 PM stop, set the hours back to 14-22. NOTE: the dated
// DIALER_PLAN (Dec 22 - Jan 2) has windows to 15:00; if that plan is ever used with callers who are ON, widen these hours to match.
export const config = { schedule: "*/2 14-17 * * 1-4" }; // Mon-Thu (1-4), 6:00-9:58 AM Pacific

const API = "https://api.cartesia.ai";
const V_CREATE = process.env.CARTESIA_VERSION || "2026-03-01";
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const TZ = { AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago", CA: "America/Los_Angeles", CO: "America/Denver", CT: "America/New_York", DE: "America/New_York", DC: "America/New_York", FL: "America/New_York", GA: "America/New_York", HI: "Pacific/Honolulu", ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis", IA: "America/Chicago", KS: "America/Chicago", KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York", MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago", MS: "America/Chicago", MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago", NV: "America/Los_Angeles", NH: "America/New_York", NJ: "America/New_York", NM: "America/Denver", NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago", OH: "America/New_York", OK: "America/Chicago", OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York", SC: "America/New_York", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago", UT: "America/Denver", VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles", WV: "America/New_York", WI: "America/Chicago", WY: "America/Denver", PR: "America/Puerto_Rico" }; // Tania, Nov 29: her George-PR leads use state "PR" -- without this they'd never pass leadOpen() and would just sit queued forever, looking identical to a working lead
// business-hours window in the lead's time zone [start, end) in hours; a few states are stricter
const STATE_HOURS = { CT: [9, 17], FL: [9, 17], OK: [9, 17], MD: [9, 17], WA: [9, 17], TX: [9, 17] };
const BUSINESS = [9, 17];

function clock(tz, d = new Date()) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(d);
  const g = (t) => (p.find((x) => x.type === t) || {}).value;
  return { day: String(g("weekday")).slice(0, 3).toLowerCase(), mins: Number(g("hour")) * 60 + Number(g("minute")), hour: Number(g("hour")) };
}
// Each agent's own calling hours inside the dialing windows, in the schedule's time zone.
// Tania, Nov 6-10: Monica 7-8 AM and 11 AM-12, George 8-9 AM and 12-1 PM, Rebecca 9-10 AM and 1-2 PM (one caller
// per hour, a break from 10 to 11). Alek is not limited (floating, Tania's own calls).
// Tania, Nov 16: opened this up -- Monica, George and Rebecca can each call anywhere across the full saved
// dialing window now, instead of a narrow one-hour turn, so the window itself (set in Voice Studio) is what
// paces them, not this list. Voice Studio can still override per-agent with settings.agentHours if she ever
// wants the staggered turns back.
const DEFAULT_AGENT_HOURS = { monica: [["00:00", "23:59"]], george: [["00:00", "23:59"]], rebecca: [["00:00", "23:59"]] };
const toMins = (s) => { const m = String(s || "").match(/^(\d{1,2}):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; };
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const liveOn = () => String(process.env.VOICE_CALLING_ENABLED || "").toLowerCase() === "on";
const cap = () => Math.max(1, Math.min(300, parseInt(process.env.VOICE_DAILY_CAP, 10) || 80));
// Campaign caller IDs. Rachel's line (CARTESIA_ALEK_NUMBER_ID: Rachel answers it, Alek calls out on it) stays out of the
// campaign rotation so it never gets flagged as spam and is always free for inbound calls.
const ALEK_NUM = () => String(process.env.CARTESIA_ALEK_NUMBER_ID || "").trim();
const numberIds = () => { const all = String(process.env.CARTESIA_FROM_NUMBER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean), out = all.filter((id) => id !== ALEK_NUM() && id !== String(process.env.CARTESIA_JENNA_NUMBER_ID || "").trim()); return out.length ? out : all; };
let EXTRA_IDS = {};
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
async function cart(method, path, body) {
  const r = await fetch(API + path, { method, headers: { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(String(d.message || d.error || "Cartesia " + r.status).slice(0, 200)); return d;
}
// Alek's one agent switches to Brazilian Portuguese for pt leads and back for English/Spanish leads.
// Tania, Nov 11: Alek speaks ONE language per call. Mixing English and Spanish in the same call gets him hung up on,
// so his agent is set to a single primary language with no extra languages before every call.
const ALEK_LANGS = { en: { primary: "en", additional: ["es-MX"] }, es: { primary: "es-MX", additional: ["en"] }, pt: { primary: "pt-BR", additional: [] } }; // Nov 16: bilingual EN + Latin Spanish
// Tania, Dec 7 2026: Rebecca has no separate Portuguese agent -- same switch-on-demand pattern as voice-calls.mjs.
async function rebeccaLanguage(id, lang) {
  const d = await cart("GET", "/v1/agents/" + encodeURIComponent(id));
  const cur = ((d.config || (d.agent && d.agent.config)) || {}).language || {};
  const isPt = String(cur.primary || "") === "pt-BR";
  if (lang === "pt") { if (!isPt) await cart("PATCH", "/v1/agents/" + encodeURIComponent(id), { config: { language: { primary: "pt-BR", additional: ["en"] } } }); return; }
  if (isPt) await cart("PATCH", "/v1/agents/" + encodeURIComponent(id), { config: { language: { primary: "en", additional: ["es-MX"] } } });
}
async function alekLanguage(id, lang, store) {
  const want = ALEK_LANGS[lang] || ALEK_LANGS.en;
  const d = await cart("GET", "/v1/agents/" + encodeURIComponent(id));
  const cur = ((d.config || (d.agent && d.agent.config)) || {}).language || {};
  const extras = Array.isArray(cur.additional) ? cur.additional.length : 0;
  if (String(cur.primary || "") === want.primary && extras === want.additional.length) return;
  await cart("PATCH", "/v1/agents/" + encodeURIComponent(id), { config: { language: want } });
}
const agentId = (name) => process.env["CARTESIA_AGENT_" + String(name || "").toUpperCase()] || EXTRA_IDS[String(name || "").toLowerCase()] || "";
function e164(p) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.length === 10) d = "1" + d;
  return /^1[2-9]\d{2}[2-9]\d{6}$/.test(d) ? "+" + d : "";
}
// Tania, Dec 4 2026 ("time-stamped operational logging... when a lead was evaluated, which agent was assigned,
// whether the lead was called or skipped, why it was skipped, and which configuration version was active. Do
// not include sensitive patient information or unnecessary personal data"): one line per decision, straight to
// Netlify's own function logs (no new store, no extra cost) -- never the lead's name, business or full phone,
// just enough to answer exactly those questions. configVersion is the live deploy's own commit (Netlify sets
// COMMIT_REF automatically) so a log line always says which code was running when it fired.
const CONFIG_VERSION = String(process.env.COMMIT_REF || "").slice(0, 7) || "dev";
function logDecision(lead, agent, decision, reason) {
  try {
    console.log(JSON.stringify({
      at: new Date().toISOString(),
      leadId: lead && lead.id ? lead.id : (lead && lead.phone ? "***" + String(lead.phone).replace(/\D/g, "").slice(-4) : "unknown"),
      agent: agent || "",
      decision, // "called" | "skipped" | "error"
      reason: reason || "",
      configVersion: CONFIG_VERSION,
    }));
  } catch (e) {}
}
// Tania, Nov 11: the last call of the day goes out at 4:45 PM in the LEAD's own time zone, never later.
// That stops East Coast prospects being rung as they walk out, and still leaves the West Coast open.
const LAST_CALL_MINS = 16 * 60 + 45;
function leadOpen(lead) {
  const tz = TZ[lead.state]; if (!tz) return false;
  const c = clock(tz); const w = STATE_HOURS[lead.state] || BUSINESS;
  const end = Math.min(w[1] * 60, LAST_CALL_MINS);
  return DAYS.indexOf(c.day) >= 1 && DAYS.indexOf(c.day) <= 5 && c.mins >= w[0] * 60 && c.mins < end;
}

export default async () => {
  // Tania, Nov 25: "turn off dialer for the whole weekend starting now until Monday" -- Thursday (Thanksgiving)
  // still falls inside the Mon-Thu cron/plan windows below, so it needs its own explicit stop, not just the
  // existing Fri/Sat/Sun rules further down.
  if (dialerBlackoutActive()) return new Response("off: weekend blackout (resumes Monday)");
  if (!liveOn() || !process.env.CARTESIA_API_KEY || !numberIds().length) return new Response("off");
  const store = getStore({ name: "voice-studio", consistency: "strong" });
  EXTRA_IDS = (await store.get("agent-ids", { type: "json" }).catch(() => null)) || {};
  const q = await store.get("queue", { type: "json" });
  if (!q || q.paused || !Array.isArray(q.leads) || !q.leads.length) return new Response("idle");
  // Tania's hard rule (Nov 7): nothing goes out after 6 PM New York time, and never on weekends.
  const ny = clock("America/New_York");
  if (ny.hour >= 18 || ny.day === "sat" || ny.day === "sun") return new Response("after 6 PM New York time");
  // Tania, Nov 7: campaigns call Monday to Thursday only (doctors leave early or are off on Fridays). Alek's callbacks still run lead by lead.
  if (ny.day === "fri") return new Response("no campaign calls on Fridays");
  // Tania, Nov 16: this week only Jenna and George dial, in their own windows (the dated Black Friday plan).
  // Tania, Nov 29: once that dated plan lapses (after Nov 30), Tue/Wed/Thu fall to the STANDING_PLAN instead --
  // same shape, same Jenna+George-only rule, just no end date -- so they keep actually dialing instead of this
  // whole PLAN branch going false and silently falling back to the old single-agent path below (which hard-skips
  // Jenna outright and gives George the wrong/no script). DATED wins if both would somehow be true on the same day.
  const DATED = planActive();
  const ACTIVE_PLAN = DATED ? DIALER_PLAN : (standingPlanDayActive() ? STANDING_PLAN : null);
  const PLAN = !!ACTIVE_PLAN;
  const s0 = q.settings || {};
  const s = PLAN ? Object.assign({}, s0, { tz: ACTIVE_PLAN.tz, agentHours: null }) : s0;
  const tz = s.tz || "America/New_York", now = clock(tz);
  let win = 0;
  if (PLAN) {
    if (!Object.keys(ACTIVE_PLAN.agents).some((n) => planWindow(n, now.mins, ACTIVE_PLAN) >= 0)) return new Response("plan: nobody's calling window right now");
  } else {
    if (!(s.days || []).includes(now.day)) return new Response("not a dialing day");
    // Up to two dialing windows a day (for example 8-9 AM and 1-2 PM).
    const wins = [[toMins(s.start), toMins(s.end)], [toMins(s.start2), toMins(s.end2)]];
    win = wins.findIndex(([a, b]) => a >= 0 && b > a && now.mins >= a && now.mins < b);
    if (win < 0) return new Response("outside window");
  }

  // Monthly budget: how many more 6-minute calls fit under the stop line (unfinished calls count at full length).
  const gate = await budgetGate(store, 1, 6);
  if (!gate.ok) {
    q.paused = true; q.pauseReason = "budget"; q.lastRun = Date.now();
    await store.setJSON("queue", q);
    return new Response("paused: monthly budget reached");
  }
  let allowance = gate.allowance;

  const day = today(), countsKey = "count-" + day, dialedKey = "dialed-" + day;
  const dnc = (await store.get("dnc", { type: "json" })) || [];
  const dialed = (await store.get(dialedKey, { type: "json" })) || [];
  const counts = (await store.get(countsKey, { type: "json" })) || {};
  // pace 0.5 = one call every 2 minutes: rest on odd minutes
  if (Number(s.perMinute) === 0.5 && now.mins % 2 === 1) return new Response("resting (1 call every 2 minutes)");
  const perRun = Number(s.perMinute) === 0.5 ? 1 : Math.max(1, Math.min(5, parseInt(s.perMinute, 10) || 1));
  // Campaigns dial AT THE SAME TIME: the pace applies to each campaign line separately
  // (Media Network = Rebecca, Compliance doctors = Monica, Compliance attorneys = George, Alek on his own), and each
  // caller has her/his own limit per window (Tania, Nov 3: Monica and George each get their own 12).
  const line = (a) => a === "rebecca" ? "media" : a || "other";
  // Tania, Nov 12: a day of calls was lost to travel agencies -- Monica, George and Rebecca sell website
  // compliance to doctors and attorneys; a travel agency is never their lead. BUG FOUND Dec 3 2026 (Tania, after
  // a real-call review with Gips): this guard's COMPLIANCE_CALLERS set never included "jenna", so her leads
  // skipped this check entirely -- that is the actual root cause of travel agencies reaching Jenna's queue, not
  // a Lead Prospector or WorkPilot problem. (webswan-lead-prospector is a separate repo this session has no
  // access to, so its own ingestion/classification step itself hasn't been inspected -- see the note I'm sending
  // Tania about that.) Fixed here, and upgraded from a travel-only blocklist to a real ALLOW-list per Tania's
  // Dec 3 2026 mandate: authorized is ONLY doctors/medical practices, dentists/dental practices, attorneys/law
  // firms -- everything else (travel, real estate, restaurants, retail, or simply no industry signal at all) is
  // blocked and flagged for review rather than called, application-level, not left to the agent's own prompt.
  // Word boundaries matter: Contour, Detour, Travis and Tourette are real practice names and must still go through.
  // Tania, Dec 3 2026: broadened past the bare words "doctor/medical/attorney" to real specialty names --
  // a dermatology or orthopedic practice almost never puts the word "doctor" or "medical" in its own business
  // name, and a narrow list would have flagged most of them as "ambiguous" and silently stopped calling them.
  // AUTHORIZED_INDUSTRY/PROHIBITED_INDUSTRY/COMPLIANCE_CALLERS/industryCheck moved to dialer-plan.mjs Dec 4 2026 -- shared with voice-calls.mjs's manual "start" action so a manual call can't bypass this either.
  const winKey = "win-" + day, winCounts = (await store.get(winKey, { type: "json" })) || {};
  const perWin = Number(s.perWindow) || 0, placedBy = {};
  let placed = 0;

  // Tania, Nov 19: temporary read-only diagnostic -- George has placed zero calls since Nov 17 20:36 UTC
  // despite valid config, leads and windows firing. This mirrors the loop's own gates for his queued leads
  // ONLY, without touching q, any lead, or placing any call, and records which gate is actually stopping him
  // so the real cause shows up tonight instead of more guessing. Safe to delete once the cause is fixed.
  try {
    if (PLAN) {
      const gLeads = q.leads.filter((l) => l.status === "queued" && String(l.agent || "").toLowerCase() === "george");
      const winNow = planWindow("george", now.mins, ACTIVE_PLAN);
      const reasons = {}; const bump = (r) => { reasons[r] = (reasons[r] || 0) + 1; };
      for (const lead of gLeads) {
        if (winNow < 0) { bump("not george's plan window right now"); continue; }
        if (lead.notBefore && Date.now() < lead.notBefore) { bump("notBefore (follow-up wait)"); continue; }
        if (allowance <= 0) { bump("no monthly budget allowance left"); continue; }
        const winCap0 = planCap("george", winNow, ACTIVE_PLAN);
        if (winCap0 && (winCounts["plan" + winNow + ":george"] || 0) >= winCap0) { bump("george's window cap already reached (" + winCap0 + ")"); continue; }
        const to0 = e164(lead.phone);
        if (!to0) { bump("invalid/missing phone on the lead"); continue; }
        if (dnc.includes(to0)) { bump("Do Not Call"); continue; }
        if (dialed.includes(to0)) { bump("already dialed today"); continue; }
        if (!leadOpen(lead)) { bump("outside lead's own business hours (state " + (lead.state || "none") + ")"); continue; }
        if (!agentId("george")) { bump("no Cartesia agent id resolves for george"); continue; }
        const pick0 = numberIds().map((id) => ({ id, n: counts[id] || 0 })).filter((x) => x.n < cap()).sort((x, y) => x.n - y.n)[0];
        if (!pick0) { bump("every caller-ID number already at today's cap"); continue; }
        bump("would be callable right now -- nothing blocking it");
      }
      if (gLeads.length) await store.set("debug-george-" + day, JSON.stringify({ at: new Date().toISOString(), windowNow: winNow, queuedCount: gLeads.length, reasons }));
    }
  } catch (e) {}

  for (const lead of q.leads) {
    if (lead.status !== "queued") continue;
    // Tania, Dec 1 2026: Alek, Monica and Rebecca are permanently off the dialer (DIALER_OFF in dialer-plan.mjs).
    // Checked here on the lead's OWN owner and on the single-agent fallback (s.agent) before any plan, window or
    // cap logic runs, so a lead still sitting in the queue assigned to one of them is simply never dialed --
    // by them or by anyone else standing in for them. The lead is left queued and untouched, not skipped or
    // errored, so nothing is lost if she brings one of them back later.
    if (dialerOff(lead.agent) || (!lead.agent && dialerOff(s.agent))) continue;
    // Tania, Dec 12 2026: Jenna is on seasonal leave until Jan 7 2027 (SEASONAL_OFF in dialer-plan.mjs). Same
    // placement and same effect as the permanent list above -- the lead stays queued and untouched, nothing is
    // skipped or errored, so her queue is still there when she comes back on Jan 8.
    if (seasonalOff(lead.agent) || (!lead.agent && seasonalOff(s.agent))) continue;
    // This week's plan: only leads one of the plan's callers takes, and only in that caller's own window.
    const planName = PLAN ? planCallerFor(lead, ACTIVE_PLAN) : "";
    if (PLAN && (!planName || planWindow(planName, now.mins, ACTIVE_PLAN) < 0)) continue;
    if (planName === "jenna" && !jennaLeadFitsNow(lead, planWindow("jenna", now.mins, ACTIVE_PLAN), now.mins)) continue; // Tania, Dec 8 2026: doctors in her morning window, attorneys in her second, West Coast not before 10 AM PT
    if (!PLAN && ["alek", "jenna"].includes(String(lead.agent || "").toLowerCase())) continue; // Tania, Nov 11: Alek never auto-dials; she gives him his calls herself. Jenna is plan-only too (DATED or STANDING) -- outside both, she stays manual/floating, same as always.
    // Tania, Nov 21: manual per-agent silence switch from Voice Studio ("a box to tick on or off ... for a day or
    // week"), independent of the weekly plan above -- checked for whichever name would actually place this call.
    if (agentSilencedToday(PLAN ? planName : (lead.agent || s.agent || ""), q.silencedAgents)) continue;
    // Checked on the resolved caller too, not just the lead's owner: with a plan active the caller is planName,
    // so another agent's lead handed to Jenna by STANDING_PLAN would otherwise still be dialed BY her.
    if (seasonalOff(PLAN ? planName : (lead.agent || s.agent || ""))) continue;
    if (COMPLIANCE_CALLERS.has(String(lead.agent || s.agent || "").toLowerCase())) {
      const chk = industryCheck(lead);
      if (!chk.ok) { lead.status = "skipped"; lead.note = chk.reason; logDecision(lead, lead.agent || s.agent, "skipped", chk.reason); continue; } // Tania, Nov 12 / Dec 3 2026
    }
    // CEO Executive Directive, Dec 5 2026: Rebecca is campaign-gated -- she must never be dialed without
    // exactly one recognized, assigned campaign. The campaign key is the same field already used for her
    // metadata.campaign below (PLAN's own campaign for this window, or the lead's own `campaign` field).
    if (String(lead.agent || s.agent || "").toLowerCase().split("_")[0] === "rebecca") {
      // Tania, Dec 7 2026: a lead Tania queued with her own script/brief (floating, >= 10 chars) is Rebecca's other
      // valid way in; with neither a recognized campaign nor a brief the lead is still skipped exactly as before.
      const rbChk = rebeccaCanDialWithBrief(PLAN ? ACTIVE_PLAN.agents[String(lead.agent || s.agent).toLowerCase()].campaign : lead.campaign, lead.mode === "floating" ? lead.task : "");
      if (!rbChk.ok) { lead.status = "skipped"; lead.note = rbChk.reason; logDecision(lead, lead.agent || s.agent, "skipped", rbChk.reason); continue; }
    }
    if (lead.notBefore && Date.now() < lead.notBefore) continue; // Eva follow-up: waits 24 hours after her email
    if (allowance <= 0) { q.paused = true; q.pauseReason = "budget"; break; }
    const ln = PLAN ? planName : line(String(lead.agent || s.agent || "").toLowerCase()), wk = (PLAN ? "plan" + planWindow(planName, now.mins, ACTIVE_PLAN) : win) + ":" + ln;
    if ((placedBy[ln] || 0) >= perRun) continue;
    const winCap = PLAN ? planCap(planName, planWindow(planName, now.mins, ACTIVE_PLAN), ACTIVE_PLAN) : perWin;
    if (winCap && (winCounts[wk] || 0) >= winCap) continue; // this caller is done for this window
    if (Object.keys(placedBy).length && placed >= perRun * 4) break;
    const to = e164(lead.phone);
    if (!to) { lead.status = "skipped"; lead.note = "invalid number"; logDecision(lead, lead.agent || s.agent, "skipped", "invalid number"); continue; }
    if (dnc.includes(to)) { lead.status = "skipped"; lead.note = "Do Not Call"; logDecision(lead, lead.agent || s.agent, "skipped", "Do Not Call"); continue; }
    if (dialed.includes(to)) continue; // try again another day
    const memo = await getLeadMemory(to); // Nov 17: what earlier calls to this number taught us
    if (memo && memo.dnc) { lead.status = "skipped"; lead.note = "Asked not to be called (lead memory)"; logDecision(lead, lead.agent || s.agent, "skipped", "Asked not to be called (lead memory)"); continue; }
    if (!leadOpen(lead)) continue; // outside the lead's business hours; stays in the queue
    const name = PLAN ? planName : String(lead.agent || s.agent || "").toLowerCase(), lang = (PLAN && ACTIVE_PLAN.agents[planName].forceLang) || (["es", "pt"].includes(lead.lang) ? lead.lang : "en"), aid = agentId(lang === "en" ? name : name + "_" + lang) || (lang === "es" || ((name === "alek" || name === "rebecca") && lang === "pt") ? agentId(name) :"");
    // Tania, Nov 23: Monica called a practice on Nov 10, then Jenna called the SAME number again on Nov 18 with the
    // same compliance pitch -- a cold-opener re-pitching a business another cold-opener already worked, from a
    // separate lead record that never checked the number's call history. Checked two ways: by phone number, and by
    // business + doctor name (Tania, Nov 23: "duplicates should be considered by phone number, business name, doctor's
    // name"), since a re-entered lead can carry a different phone number for the same practice.
    if (isDuplicateContact(memo, name)) {
      lead.status = "skipped"; lead.note = `Already called by ${memo.lastAgent} on ${new Date(memo.updatedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })} -- skipping to avoid a duplicate cold call`;
      logDecision(lead, name, "skipped", "duplicate contact (phone)");
      continue;
    }
    // Tania, Dec 9 2026: the same cold-opener never re-pitches a practice it already called in the last 30 days.
    if (!lead.followup && isRepeatColdCall(memo, name)) {
      lead.status = "skipped"; lead.note = `Already called by ${name} on ${new Date(memo.updatedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })} -- not calling the same practice twice within 30 days`;
      logDecision(lead, name, "skipped", "repeat cold call (phone)");
      continue;
    }
    const idMemo = await getIdentityMemory(lead.business, lead.name);
    if (!lead.followup && isRepeatColdCall(idMemo, name)) {
      lead.status = "skipped"; lead.note = `Already called by ${name} on ${new Date(idMemo.updatedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })} (same business/doctor name, different number) -- not calling the same practice twice within 30 days`;
      logDecision(lead, name, "skipped", "repeat cold call (business/doctor name)");
      continue;
    }
    if (isDuplicateContact(idMemo, name)) {
      lead.status = "skipped"; lead.note = `Already called by ${idMemo.lastAgent} on ${new Date(idMemo.updatedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })} (same business/doctor name, different number) -- skipping to avoid a duplicate cold call`;
      logDecision(lead, name, "skipped", "duplicate contact (business/doctor name)");
      continue;
    }
    if (!aid) continue; // agent not connected yet; stays in the queue
    const slots = PLAN ? null : (s.agentHours || DEFAULT_AGENT_HOURS)[name];
    if (slots && !slots.some(([a, b]) => now.mins >= toMins(a) && now.mins < toMins(b))) continue; // not this agent's hour; stays in the queue
    // Tania, Nov 24: George's English agent was set to Spanish-first, so he said "Hola" to English greetings. English
    // leads now get his English agent with English first (Spanish ready); Spanish leads keep his Spanish agent.
    if (name === "george" && lang === "en") { try { await alekLanguage(aid, "en", store); } catch (e) { lead.note = "language switch: " + String(e.message).slice(0, 100); continue; } }
    if (name === "alek" && !agentId("alek_pt")) { try { await alekLanguage(aid, lang, store); } catch (e) { lead.note = "language switch: " + String(e.message).slice(0, 100); continue; } }
    const floating = name === "alek" && lead.mode === "floating" && String(lead.task || "").length >= 10;
    const rbBrief = name === "rebecca" && lead.mode === "floating" && rebeccaBriefOk(lead.task); // Dec 7 2026: Tania's per-call brief for Rebecca
    if (name === "rebecca" && !agentId("rebecca_pt")) { try { await rebeccaLanguage(aid, lang); } catch (e) { if (lang === "pt") { lead.note = "language switch: " + String(e.message).slice(0, 100); continue; } } }
    const pick = floating && ALEK_NUM() ? { id: ALEK_NUM() } : numberIds().map((id) => ({ id, n: counts[id] || 0 })).filter((x) => x.n < cap()).sort((x, y) => x.n - y.n)[0];
    if (!pick) break; // every number hit today's cap
    try {
      const r = await fetch(API + "/agents/calls", {
        method: "POST",
        headers: { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "Cartesia-Version": V_CREATE, "Content-Type": "application/json" },
        body: JSON.stringify(await tempOnCall(getStore({ name: "team", consistency: "strong" }), name, {
          agent_id: aid, from_number_id: pick.id,
          outbound_calls: [{ to_number: to, metadata: { leadId: lead.id, lead: lead.name || "", business: lead.business || "", campaign: (PLAN ? ACTIVE_PLAN.agents[name].campaign : lead.campaign) || "", by: "auto-dialer" },
            dynamic_variables: { lead_id: lead.id || "", lead_name: lead.name || "", business: lead.business || "", lead_state: lead.state || "", website: lead.website || "", findings: lead.findings || "none listed", lead_memory: (memo && memo.brief) ? String(memo.brief).slice(0, 1200) : NO_MEMORY, lead_language: lang === "es" ? "Latin American Spanish" : lang === "pt" ? "Brazilian Portuguese" : "English", call_mode: name === "jenna" ? "Floating: follow Tania's task below" : name === "alek" ? (floating ? "Floating: follow Tania's task below" : "Selling: phone application (PWA) and digital e-card") : rbBrief ? "Floating: follow Tania's task below" : "standard", task: (PLAN && ["jenna", "george", "rebecca", "monica"].includes(name)) ? (planTaskFor(name, lead, lead.findings) || (floating || rbBrief ? lead.task : "none")) : (floating || rbBrief) ? lead.task : "none",
            ...(name === "rebecca" ? (() => { const rb = campaignScriptFor(PLAN ? ACTIVE_PLAN.agents[name].campaign : lead.campaign); return { campaign_label: rb.ok ? rb.label : "", campaign_script: rb.ok ? rb.script : "" }; })() : {}),
            // CSO directive, Dec 6 2026, item #4: this is George's real calling path (the scheduled auto-dialer,
            // not just a manual call from Voice Studio) -- same spanish_script dynamic variable as voice-calls.mjs's
            // manual "start" action must be sent here too, or every autodialed George call would be missing it.
            ...(name === "george" ? { spanish_script: GEORGE_SPANISH_SCRIPT } : {}) } }],
          ringing_timeout_seconds: 30, max_call_duration_minutes: 10
        }))
      });
      const d = await r.json().catch(() => ({}));
      const c0 = (d.calls || [])[0] || {};
      if (!r.ok || !c0.agent_call_id) { lead.status = "error"; lead.note = String((d && (d.message || d.error)) || (c0.error && (c0.error.message || c0.error)) || ("HTTP " + r.status)).slice(0, 160); logDecision(lead, name, "error", lead.note); continue; }
      allowance--; await budgetRecord(store, { id: c0.agent_call_id, agent: name, by: "auto-dialer", maxMin: 6 }); await startWatch(c0.agent_call_id, name, to, { business: lead.business || "", docName: lead.name || "" });
      lead.status = "called"; lead.callId = c0.agent_call_id; lead.calledAt = Date.now(); lead.note = "";
      logDecision(lead, name, "called", PLAN ? ("plan:" + planName) : "");
      if (!(floating && ALEK_NUM())) counts[pick.id] = (counts[pick.id] || 0) + 1; dialed.push(to); placed++; placedBy[ln] = (placedBy[ln] || 0) + 1; winCounts[wk] = (winCounts[wk] || 0) + 1;
      // Dec 7 2026: persist THIS call right away (not only after the whole loop), so a timeout/crash later in the run can never leave a
      // lead 'queued' with no dialed marker -- the next run, two minutes later, used to redial it (back-to-back duplicate call).
      try { const f = (await store.get(dialedKey, { type: "json" })) || []; await store.setJSON(dialedKey, [...new Set([...f, ...dialed])]); await store.setJSON("queue", q); } catch (e) {}
    } catch (e) { lead.status = "error"; lead.note = String(e.message || e).slice(0, 160); logDecision(lead, name, "error", lead.note); }
  }
  q.lastRun = Date.now();
  await store.setJSON("queue", q);
  if (placed) { await store.setJSON(countsKey, counts); await store.setJSON(dialedKey, [...new Set([...((await store.get(dialedKey, { type: "json" })) || []), ...dialed])]); await store.setJSON(winKey, winCounts); }
  return new Response("placed " + placed);
};
