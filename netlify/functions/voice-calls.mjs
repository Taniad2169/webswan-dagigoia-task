// WebSwan Voice Studio bridge: places live AI calls through Cartesia (Line agents) and reads results.
// Security (all checked here on the server, never in the browser):
//   1. Caller must be signed in with Google as one of OWNERS (Firebase ID token from webswan-voice-studio, verified with Google's keys).
//   2. Only requests from the Voice Studio page origin are accepted.
//   3. The Cartesia key never leaves Netlify. Live calling stays OFF until VOICE_CALLING_ENABLED = on.
//   4. US numbers only, a server Do Not Call list, a daily cap per caller-ID number, and numbers rotate.
// Env vars (set by Tania in Netlify, never in code):
//   CARTESIA_API_KEY          sk_car_... from play.cartesia.ai (API keys)
//   CARTESIA_FROM_NUMBER_IDS  comma-separated Cartesia phone-number IDs (up to 5 on the Startup plan)
//   CARTESIA_AGENT_GEORGE     Cartesia agent ID for George  (also _REBECCA, _MONICA, _ALEK, _TATIANA)
//   VOICE_CALLING_ENABLED     "on" to allow live calls (anything else = practice only)
//   VOICE_DAILY_CAP           optional: max calls per number per day (default 80)
import { startWatch } from "../lib/call-watch.mjs";
import { leadMemoryText, getLeadMemory, getIdentityMemory, isDuplicateContact } from "../lib/lead-memory.mjs";
import { findActiveCallback } from "../lib/callback-dedupe.mjs";
import { stripWpPrefix } from "../lib/wp-sync-helpers.mjs";
import { runWorkpilotSync, recentProspectorLeads } from "./ai-calls-workpilot.mjs";
import { askAI, webSearch, fmtResults, researchWeb, getSettings, brainFor, teamStore, addMessages, phoneNotes } from "../lib/team.mjs";
import { startJobs } from "./team-daily.mjs";
import crypto from "node:crypto";
import { verifyOwner } from "../lib/auth.mjs";
import { getStore } from "@netlify/blobs";
import { sanitizeCal, callScript, openSlots, pickChoices, say, busyWindow, scriptCode, STATE_TZ } from "../lib/cal.mjs";
import { fallbackRachelScript, nextRachelSlot } from "../lib/rachel-pipeline.mjs";
import { PUSHBACK_REBUTTAL_SHORT } from "../lib/pushback-rebuttal.mjs";
import { loadBudget, budgetSummary, budgetGate, budgetRecord, budgetSync, allAgentIds, sanitizeBudget } from "../lib/budget.mjs";

const PROJECT_ID = "webswan-voice-studio";
const OWNERS = ["thewebswann@gmail.com", "taniadomingue373@gmail.com"];
const ALLOWED_ORIGINS = ["https://taniad2169.github.io", "https://webswan-billing.netlify.app"];
// Tania, Nov 23: Sebastien now has his own live Cartesia agent (set up directly in Cartesia, answering
// inbound as the Marketing Operations Director, MOD); listed here so Voice Studio can actually see/manage
// him too. Jonathan is the new, separate OUTBOUND-only agent -- Compliance Tech Coordinator (CID) -- who
// calls businesses back to go over their real audit findings once Rachel has booked the appointment.
// Inbound (Sebastien/MOD) and outbound (Jonathan/CID) are never the same call and never mixed.
// Tania, Nov 27: "Mariska should have Rebecca's number... she is inbound and outbound like Rachel" --
// same split as rachel/rachelout: "rebecca" stays her existing OUTBOUND identity (on-demand calls,
// appointment callbacks, dialer-plan safety windows -- none of that changes). "rebeccain" is a NEW,
// separate Cartesia agent (same voice/identity, same phone number, built via the existing "agent_create"
// action cloning from "rebecca") that answers when someone calls her line IN, so her outbound calls keep
// their voicemail-safe "wait for a human to speak first" behavior while her inbound line greets right away.
const AGENTS = ["george", "rebecca", "rebeccain", "monica", "alek", "jenna", "jennifer", "rachel", "rachelout", "sebastien", "jonathan", "jonathanin"]; // jonathanin: Tania's private inbound line to Jonathan (Dec 11 2026)
// Tania, Nov 12: Alek and Jenna never work from a fixed script. They only call with her task/brief for that call.
// Tania, Dec 27 2026: George added -- his live prompt (call-scripts.mjs's GEORGE_HOW, via the shared Dec 25
// MASTER_CONVO) already reads {{call_mode}}/{{task}} exactly like Jenna's does ("with no campaign, Tania's
// brief ({{call_mode}}: {{task}})") -- this only ever takes effect when a caller explicitly passes
// mode: "floating" (his scheduled autodial calls never do, so they are unaffected), giving him the same
// manual campaign-dropdown support Jenna already has in Voice Studio, without touching his scheduled dialer.
const TASKED = (n) => n === "alek" || n === "jenna" || n === "george";
// Tania, Dec 7 2026: Rebecca is her on-demand floating outbound caller + appointment setter. She keeps her ready-made
// campaigns but also accepts a free-form per-call brief (sent as {{task}}), so the floating-brief checks cover her too.
const BRIEFED = (n) => TASKED(n) || n === "rebecca";
const BRIEFED_NAME = (n) => n === "jenna" ? "Jenna" : n === "rebecca" ? "Rebecca" : "Alek";
// Rachel, Tania's virtual coordinator, now answers both compliance and WebSwan Media Network (advertising) questions on one line.
// Tania, Nov 14: the old (239) 667-0151 compliance line was Marblism, which she no longer uses — everything
// runs on her own Voice Studio now, so compliance and advertising both default to the one real line (316-248-6839)
// unless she sets RACHEL_COMPLIANCE_NUMBER to something else.
const RACHEL_ADVERTISING = process.env.RACHEL_ADVERTISING_NUMBER || "+13162486839";
const RACHEL_COMPLIANCE = process.env.RACHEL_COMPLIANCE_NUMBER || RACHEL_ADVERTISING;
function rachelTransfers(agent) {
  const comp = { destination: { type: "phone", phone_number: RACHEL_COMPLIANCE }, condition: "The person has questions about website compliance, ADA, privacy, HIPAA, the audit findings or the risk, and agrees to be transferred to Rachel, WebSwan Digital Solutions' compliance coordinator." };
  const ads = { destination: { type: "phone", phone_number: RACHEL_ADVERTISING }, condition: "The person wants more information about WebSwan Media Network, advertising, visibility or being added to the directory, and agrees to be transferred to Rachel, the advertising coordinator." };
  // Rachel (our own Cartesia receptionist) hands the caller to Tania when TANIA_TRANSFER_NUMBER is set
  // Tania, Nov 7: every caller can hand the person to Tania (her business line unless TANIA_TRANSFER_NUMBER says otherwise).
  const tania = String(process.env.TANIA_TRANSFER_NUMBER || "+14158770687").trim();
  const toTania = tania ? [{ destination: { type: "phone", phone_number: tania }, condition: "The person wants to speak with Tania, the founder (for example after asking if you are an AI or if the call is recorded), or asks something only Tania can answer, and says yes to being connected to her." }] : null;
  const plusTania = (list) => (list || []).concat(toTania && !(list || []).some((x) => x.destination.phone_number === tania) ? toTania : []);
  // When both lines are the same (our own Rachel answers both), merge them into one transfer: Cartesia needs unique destinations.
  const both = RACHEL_COMPLIANCE === RACHEL_ADVERTISING ? [{ destination: comp.destination, condition: "The person has questions about website compliance (ADA, privacy, HIPAA, the audit findings or the risk) or about WebSwan Media Network (advertising, visibility, the directory), and agrees to be transferred to Rachel." }] : [comp, ads];
  const map = { monica: [comp], george: both, rebecca: [ads], rebeccain: toTania, alek: both, jenna: both, rachel: null, jonathan: toTania }; // Tania, Nov 24: Jonathan hands the prospect to Tania at the end of his review. Tania, Dec 7 2026: Rachel (inbound) NEVER transfers to Tania -- she always takes a message (rachel-after-call.mjs RACHEL_RULES rule 3b), so she gets no transfer_to_number tool.
  // Tania, Nov 13: Jenna NEVER blind-transfers to Tania — she keeps the prospect engaged and books the calendar instead (see her chat briefing). Still fine for Rachel (compliance/ads).
  if (["monica", "george", "rebecca", "alek"].includes(agent)) return plusTania(map[agent]);
  if (agent === "jenna") return map.jenna;
  return map[agent] || null;
}
// Jennifer is the AI receptionist for WSMN clients: she gets the directory lookup tool, not Tania's onboarding calendar.
const RECEPTIONISTS = ["jennifer"];
// Which webhook tools each agent gets. Rachel answers The WebSwan's own line: directory lookup + Tania's calendar.
// Every calling agent gets Tania's calendar (check_availability reads her Google Calendar busy times; book_appointment re-checks before booking).
// Receptionists answer calls that Voice Studio didn't start, so there are no dynamic variables (lead_state, lead_id):
// they get the "In" versions of the calendar tools, which ask the model for those details instead.
// Tania, Dec 2 2026: cold callers (George, Jenna, Monica) never set an appointment live on a call anymore --
// Rachel is the only one who ever books one, after the email. They used to carry "slots"/"book" (check_availability
// / book_appointment) as a fallback for the old "if the doctor is available" branch, which is gone from their
// scripts now; leaving the tools registered let a model call book_appointment anyway even though the prompt said
// not to, which is exactly how a cold-caller lead could still turn orange in WorkPilot on its own. Pulled the
// calendar tools out at the source instead of only telling them not to use it -- they keep "headsUp" (tell_tania_who)
// since they can still transfer someone to Tania if asked whether they're an AI.
// Tania, Dec 17 2026, her decision: give Jonathan live calendar-booking power so a hot lead can turn orange
// straight from his own call. He already had "book" (the shared tool) by falling into the catch-all below --
// that's what his own script already assumed ("if an appointment with the CEO was set, the lead turns orange
// automatically"). The real gap was never the tool itself, it was that the shared "book" tool can't tell
// voice-tools.mjs which agent placed the call, so a Tania-appointment booked during JONATHAN'S OWN
// (compliance-topic) call fell through the keyword guess into "appointment with Jonathan" instead of orange.
// Giving him his own "bookJon" tool (same booking, plus a fixed booked_by:"jonathan" field) instead of the
// shared one fixes that at the source -- everyone else keeps "book" exactly as before.
// Tania, Dec 26 2026: "add it" -- Sebastien answers the 229 line and now books the 10-minute appointment with Tania himself,
// with the same inbound calendar tools Rachel has (caller lookup, open times, booking).
const TOOLSET = (a) => a === "jonathanin" ? [] : a === "sebastien" ? ["caller", "slotsIn", "bookIn"] : a === "jennifer" ? ["provider", "client", "slotsIn", "bookIn"] : a === "rachel" ? ["caller", "provider", "slotsIn", "bookIn"] : a === "rebeccain" ? ["caller", "slotsIn", "bookIn", "headsUp"] : (a === "george" || a === "jenna" || a === "monica") ? ["headsUp"] : a === "jonathan" ? ["slots", "bookJon", "headsUp"] : ["slots", "book", "headsUp"];
// Virtual-receptionist plans. "basic" = appointment setter only: Jennifer gets name, practice, phone and hours, nothing else.
const CLIENT_PLANS = {
  basic299: { label: "$299 Partial (standalone): appointment setter only", full: false },
  wsmn69_399: { label: "$89 WSMN Found + Leads + Calendar + $399 receptionist", full: true },
  wsmn149_299: { label: "(old) $149 WSMN + $299 receptionist", full: true },
  full499: { label: "$499 Full Service (standalone)", full: true }
};
const CLIENT_FIELDS = { type: 12, providerName: 160, practiceName: 200, address: 300, officePhone: 30, notifyEmail: 160, jennLine: 30, hours: 1000, greeting: 400,
  website: 300, specialties: 1000, yearsInBusiness: 60, reviews: 300, insurance: 1000, cashPay: 300, consultation: 300, providerCode: 12, script: 45000, notes: 2000, minutesIncluded: 8,
  contactName: 160, contactPhone: 30, startDate: 20, baaSigned: 20, source: 30 };
import { withPhoneRules, RACHEL_LANGUAGE } from "../lib/phone-rules.mjs";
import { planTaskFor, jennaOfferTask, georgeOfferTask, rebeccaOfferScript, donorTrustTask, COMPLIANCE_CALLERS, industryCheck, classifyIndustry, COMPLIANCE_TOPIC, COMPLIANCE_TOPIC_ES, callerAllowed, agentSilencedToday } from "../lib/dialer-plan.mjs";
import { getSpecialNote, setSpecialNote, clearSpecialNote } from "../lib/special-notes.mjs";
import { autoKeyMatches } from "../lib/rebecca-auto.mjs";
import { REBECCA_COMPLIANCE_SCRIPT } from "../lib/rebecca-compliance-script.mjs";
import { rebeccaCanDial, campaignScriptFor, rebeccaCampaignGateApplies, rebeccaCanDialWithBrief, rebeccaBriefOk } from "../lib/rebecca-campaigns.mjs";
import { CALL_BLOCKS, GEORGE_SPANISH_SCRIPT } from "../lib/call-scripts.mjs";
import { TEMP_AGENTS, TEMP_PROMPT_AGENTS, TEMP_CALL_AGENTS, TEMP_MAX_ACTIVE, TEMP_MAX_DAYS, TEMP_MAX_CHARS, cleanTempText, activeTemp, tempBlock, withTemp, reconcileTemp, tempOnCall } from "../lib/temp-instructions.mjs";
import { readPromptCheckStatus, readPromptErrorHistory, isProblemState, correctiveAction, setProductionApproval, getProductionApprovals, PERMANENT_CHAR_TARGET, PERMANENT_CHAR_HARD_CAP, validateAssembledPrompt, recordPromptCheck, notifySyncProblemChange, SYNC_STATE } from "../lib/prompt-safeguards.mjs";
import { getLastVerifiedVersion, recordPromptVersion } from "../lib/prompt-history.mjs";
import { recordVoiceVersion, getPreviousVoiceVersion, getVoiceVersionHistory, getOriginalVoiceVersion } from "../lib/voice-history.mjs";
// Tania, Dec 17 2026, her exact words: "the lead show be orange in studio for me to see ... he doesn't have to
// message me on orange leads but visible in studio" -- reused as-is from jonathan-after-call.mjs so the
// orange/hot-and-confirmed rule lives in exactly one place.
import { confirmedAppointment } from "./jonathan-after-call.mjs";
const API = "https://api.cartesia.ai";
const V_CREATE = process.env.CARTESIA_VERSION || "2026-03-01";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
const TOOLS_URL = "https://webswan-billing.netlify.app/.netlify/functions/voice-tools";
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

let jwksCache = { keys: null, at: 0 };

function cors(origin) {
  const ok = ALLOWED_ORIGINS.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  };
}
function reply(status, body, origin) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });
}
const b64urlJson = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

async function verifyFirebaseToken(token) {
  const parts = (token || "").split(".");
  if (parts.length !== 3) throw new Error("bad token");
  const header = b64urlJson(parts[0]), payload = b64urlJson(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("bad token header");
  if (!jwksCache.keys || Date.now() - jwksCache.at > 3600e3) {
    const r = await fetch(JWKS_URL);
    if (!r.ok) throw new Error("cannot load Google keys");
    jwksCache = { keys: (await r.json()).keys, at: Date.now() };
  }
  const jwk = jwksCache.keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("unknown key");
  const key = crypto.createPublicKey({ key: jwk, format: "jwk" });
  const ok = crypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), key, Buffer.from(parts[2], "base64url"));
  if (!ok) throw new Error("bad signature");
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== PROJECT_ID || payload.iss !== "https://securetoken.google.com/" + PROJECT_ID) throw new Error("wrong project");
  if (!(payload.exp > now) || !(payload.iat <= now + 60) || !payload.sub) throw new Error("expired");
  if (!payload.email_verified) throw new Error("email not verified");
  return String(payload.email || "").toLowerCase();
}

const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
// Tania, Nov 19: a “name” that’s just a bare category (“dentist”, “chiropractor”) or the phone number itself
// typed into the name field isn’t a real name. This catches both so a lead like that can never reach an agent
// disguised as a named lead -- it gets routed to the Needs Info queue instead (Sebastien reviews it).
const BARE_CATEGORY_WORDS = new Set(["dentist", "dentists", "doctor", "doctors", "physician", "physicians", "chiropractor", "chiropractors", "chiropractic", "attorney", "attorneys", "lawyer", "lawyers", "law firm", "clinic", "dermatologist", "dermatologists", "dermatology", "plumber", "plumbers", "plumbing", "electrician", "electricians", "contractor", "contractors", "medical", "practice", "office", "business", "company", "dental", "surgeon", "surgeons"]);
function usableName(v) {
  const s = clean(v, 200);
  if (!s) return "";
  const digitsOnly = s.replace(/\D/g, "");
  const compact = s.replace(/\s/g, "");
  if (digitsOnly.length >= 7 && digitsOnly.length / Math.max(1, compact.length) > 0.6) return ""; // mostly a phone number
  if (BARE_CATEGORY_WORDS.has(s.trim().toLowerCase())) return ""; // just a category, not a name
  return s;
}
const numberIds = () => String(process.env.CARTESIA_FROM_NUMBER_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
// agents created from Voice Studio are remembered in Blobs ("agent-ids"); a Netlify env var always wins
let EXTRA_IDS = {};
const agentId = (name) => process.env["CARTESIA_AGENT_" + String(name || "").toUpperCase()] || EXTRA_IDS[String(name || "").toLowerCase()] || "";
// Languages: an agent's English version is its base name; other languages are separate Cartesia agents
// saved as name_es (Latin American Spanish) and name_pt (Brazilian Portuguese).
const LANGS = { en: "English", es: "Latin American Spanish", pt: "Brazilian Portuguese" };
// Tania, Nov 23: Jenna calls natively in all three languages -- English, Latin American Spanish and Brazilian
// Portuguese -- each its own Cartesia agent with its own native voice, same pattern as her Spanish agent already.
const ALLOWED_LANGS = { jonathanin: ["en"], rebecca: ["en", "es", "pt"], rebeccain: ["en", "es"], monica: ["en", "es"], george: ["en", "es"], alek: ["en", "es", "pt"], jennifer: ["en", "es"], jenna: ["en", "es", "pt"] };
const agentKey = (name, lang) => (lang && lang !== "en" ? name + "_" + lang : name);
// The English agents are multilingual (English + Mexican Spanish), so Spanish calls use them when no separate Spanish agent exists.
const callAgentId = (name, lang) => agentId(agentKey(name, lang)) || (lang === "es" || ((name === "alek" || name === "rebecca") && lang === "pt") ? agentId(name) : "");
// Alek has no separate Portuguese agent (plan limit): his one agent switches to Brazilian Portuguese for a pt call
// and back to English + Mexican Spanish for the next English or Spanish call.
// Tania, Nov 11: Alek speaks ONE language per call. Mixing English and Spanish in the same call gets him hung up on,
// so his agent is set to a single primary language with no extra languages before every call.
// Tania, Nov 16 (later): every agent speaks English AND Latin American Spanish and switches with ease when the person
// needs the other language. Alek starts in the lead's language with the other one ready; Portuguese stays single-language.
const ALEK_LANGS = { en: { primary: "en", additional: ["es-MX"] }, es: { primary: "es-MX", additional: ["en"] }, pt: { primary: "pt-BR", additional: [] } };
// Starting language per agent (all bilingual): English first, Spanish ready. Tania, Nov 24: George's English agent is
// English-first too (his Spanish agent, george_es, handles Spanish leads) -- he was saying "Hola" to English greetings.
const AGENT_LANGS = (n) => ({ primary: "en", additional: ["es-MX"] });
// Tania, Dec 7 2026: Rebecca keeps her one voice/accent for every language (no separate Portuguese agent), so a
// Brazilian Portuguese call runs on HER own agent with Portuguese as the primary language and English ready --
// the same fall-back pattern as Alek's pt -- and the next English/Spanish call puts her back to English + Latin
// Spanish. Only touches the agent when it actually has to (a pt call, or restoring after one).
async function rebeccaLanguage(id, lang) {
  const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
  const cur = ((d.config || (d.agent && d.agent.config)) || {}).language || {};
  const isPt = String(cur.primary || "") === "pt-BR";
  if (lang === "pt") { if (!isPt) await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { language: { primary: "pt-BR", additional: ["en"] } } }); return; }
  if (isPt) await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { language: AGENT_LANGS("rebecca") } });
}
async function alekLanguage(id, lang, store) {
  const want = ALEK_LANGS[lang] || ALEK_LANGS.en;
  const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
  const cur = ((d.config || (d.agent && d.agent.config)) || {}).language || {};
  const extras = Array.isArray(cur.additional) ? cur.additional.length : 0;
  if (String(cur.primary || "") === want.primary && extras === want.additional.length) return;
  await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { language: want } });
}
const MODES = { selling: "Selling: phone application (PWA) and digital e-card", floating: "Floating: follow Tania's task below" };
const LANG_RULE = {
  es: "LANGUAGE (HIGHEST PRIORITY): Speak only in neutral Latin American Spanish (Mexican / Latin American style, use \"usted\"). Never use Spain Spanish words or the \"vosotros\" form. If the person clearly prefers English, switch to English politely.",
  pt: "LANGUAGE (HIGHEST PRIORITY): Speak only in Brazilian Portuguese (português do Brasil), never European Portuguese. If the person clearly prefers English, switch to English politely."
};
const liveOn = () => String(process.env.VOICE_CALLING_ENABLED || "").toLowerCase() === "on";
const cap = () => Math.max(1, Math.min(300, parseInt(process.env.VOICE_DAILY_CAP, 10) || 80));
function e164(p) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.length === 10) d = "1" + d;
  return /^1[2-9]\d{2}[2-9]\d{6}$/.test(d) ? "+" + d : "";
}
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

async function cartesia(method, path, version, body) {
  // Dec 22 2026: a call placed for Rebecca or Jenna carries Tania's active temporary instructions in its per-call notes (their prompts have no room; see lib/temp-instructions.mjs)
  if (method === "POST" && path === "/agents/calls" && body && body.agent_id) {
    const nm = TEMP_CALL_AGENTS.find((n) => ["en", "es", "pt"].some((l) => agentId(agentKey(n, l)) === body.agent_id));
    if (nm) await tempOnCall(teamStore(), nm, body);
  }
  const r = await fetch(API + path, {
    method,
    headers: { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": version, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch (e) { data = { message: text.slice(0, 300) }; }
  if (!r.ok) throw new Error((data && (data.message || data.error || data.detail)) ? String(data.message || data.error || JSON.stringify(data.detail)).slice(0, 300) : "Cartesia error " + r.status);
  return data;
}

// Keep only what Voice Studio needs (no raw provider data).
function slimCall(c) {
  if (!c) return null;
  const t = c.telephony_params || {};
  return {
    id: c.id || c.agent_call_id || "", agentId: c.agent_id || "", status: c.status || "",
    start: c.start_time || null, end: c.end_time || null, endReason: c.end_reason || "",
    to: t.to || "", from: t.from || "",
    dir: t.direction === "inbound" || /inbound/i.test(String(c.direction || "")) ? "in" : "out", summary: c.summary || "",
    metadata: c.metadata || null,
    transcript: Array.isArray(c.transcript) ? c.transcript.slice(0, 400).map((x) => ({ role: x.role, text: clean(x.text, 2000), at: x.start_timestamp })) : []
  };
}

// Tania, Nov 15: self-expiring campaign scripts. Markers must match voice-studio/index.html's BR_S0/BR_S1 exactly —
// that's the one place that writes this block; this only ever erases it once its 24h-1 week window is up.
const SCRIPT_S0 = "### YOUR SCRIPT (WebSwan)", SCRIPT_S1 = "### END YOUR SCRIPT";
function scriptMarkerAt(t, m, from) { const k = t.indexOf("\n" + m, from || 0); return k < 0 ? (!from && t.startsWith(m) ? 0 : -1) : k + 1; }
function clearScriptBlock(t) {
  const i = scriptMarkerAt(t, SCRIPT_S0), j = i >= 0 ? scriptMarkerAt(t, SCRIPT_S1, i + 1) : -1;
  if (i < 0 || j < i) return { changed: false, text: t };
  return { changed: true, text: (t.slice(0, i) + t.slice(j + SCRIPT_S1.length)).replace(/\n{3,}/g, "\n\n").trim() };
}
// Called every 15 min from team-schedule.mjs. For any agent whose script expiry has passed, fetches her live
// Cartesia prompt, clears only the SCRIPT block (personality/rebuttals/prompt untouched), and writes it back.
export async function sweepExpiredScripts() {
  const st = teamStore();
  const exp = (await st.get("script-expiry", { type: "json" })) || {};
  const now = Date.now();
  const due = Object.keys(exp).filter((k) => exp[k] && exp[k].expiresAt <= now);
  if (!due.length) return { cleared: 0, checked: 0 };
  let cleared = 0;
  for (const name of due) {
    try {
      const id = AGENTS.includes(name) ? agentId(agentKey(name, "en")) : "";
      if (!id) { delete exp[name]; continue; }
      const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
      const cfg = d.config || (d.agent && d.agent.config) || {};
      const { changed, text } = clearScriptBlock(String(cfg.instructions || ""));
      if (changed) { await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { instructions: text } }); cleared++; }
      delete exp[name];
    } catch (e) { /* leave it queued; try again next sweep in 15 min */ }
  }
  await st.setJSON("script-expiry", exp);
  return { cleared, checked: due.length };
}

// Tania, Dec 22 2026: temporary instructions for Rebecca, Jenna and Rachel (lib/temp-instructions.mjs explains the block). The list for each agent
// lives in the AI Office store (key "temp-instructions"); the live phone prompt only holds a copy, so every change here re-writes that copy.
function tempIo() {
  return {
    ids: (name) => ["en", "es", "pt"].map((l) => agentId(agentKey(name, l))).filter((x, i, a) => x && a.indexOf(x) === i),
    get: async (id) => { const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ); return String(((d.config || (d.agent && d.agent.config)) || {}).instructions || ""); },
    patch: async (id, text) => { await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { instructions: text } }); }
  };
}
// Run by team-schedule every 15 minutes (no new schedule). Takes an instruction off the phone prompt once its end time passes, and puts the block back
// if a full prompt rewrite dropped it while an instruction is still active. Only touches an agent that has (or just had) instructions.
export async function sweepExpiredTemp() {
  const st = teamStore();
  const all = (await st.get("temp-instructions", { type: "json" }).catch(() => null)) || {};
  const now = Date.now(); let touched = 0, dirty = false;
  for (const name of TEMP_AGENTS) {
    const cur = Array.isArray(all[name]) ? all[name] : [];
    if (!cur.length) continue;
    const act = activeTemp(cur, now);
    if (TEMP_CALL_AGENTS.includes(name)) { if (act.length !== cur.length) { all[name] = act; dirty = true; } continue; } // nothing on their prompts to clean up
    try {
      const r = await reconcileTemp([name], { [name]: act }, tempIo(), now);
      touched += r[name].updated;
      if (!r[name].errors.length && act.length !== cur.length) { all[name] = act; dirty = true; }
    } catch (e) { /* try again at the next sweep */ }
  }
  if (dirty) await st.setJSON("temp-instructions", all);
  return { touched };
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);

  let email, viaOffice = false, viaAuto = false;
  // Tania, Dec 8 2026: the hourly follow-up job starts Rebecca's approved compliance follow-ups with a server-side key (see lib/rebecca-auto.mjs).
  // It is accepted for ONE action only (followup_call_rebecca), which runs every normal start gate.
  if (autoKeyMatches(req.headers.get("x-rebecca-auto"))) { viaAuto = true; email = OWNERS[0]; }
  else try { email = await verifyFirebaseToken((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "")); }
  catch (e) {
    // WorkPilot (signed in on the WebSwan task project) may only play call recordings here.
    try { email = await verifyOwner(req); viaOffice = true; } catch (e2) { return reply(401, { error: "Please sign in with Google again." }, origin); }
  }
  if (!OWNERS.includes(email)) return reply(403, { error: "This account can't place calls." }, origin);

  let b;
  try { b = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }
  // WorkPilot may play recordings, hand Eva's emailed leads to the callers (eva_handoff), and push a lead
  // straight to an agent's call list (workpilot_call) — nothing else.
  if (viaAuto && b.action !== "followup_call_rebecca") return reply(403, { error: "The automatic key only starts Rebecca's follow-up calls." }, origin);
  if (viaOffice && b.action !== "audio" && b.action !== "eva_handoff" && b.action !== "eva_handoff_list" && b.action !== "workpilot_call" && !(b.action === "followup_add" && b.followup && b.followup.source === "on-demand")) return reply(403, { error: "This account can only play recordings here." }, origin);
  const store = getStore({ name: "voice-studio", consistency: "strong" });
  EXTRA_IDS = (await store.get("agent-ids", { type: "json" }).catch(() => null)) || {};
  const hasKey = !!process.env.CARTESIA_API_KEY, nums = numberIds();

  // ===== Buyer Psychology Report (Sales Intelligence, Phase 1). Routed through voice-calls so Voice Studio's own sign-in works. =====
  if (b.action === "buyer_report_start") {
    const q = String(b.question || "").slice(0, 400).trim();
    if (q.length < 8) return reply(400, { error: "Type a buyer question first (at least a sentence)." }, origin);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const audience = ["doctor", "attorney", "no-website"].includes(b.audience) ? b.audience : "auto";
    const rec = { id, question: q, audience, at: new Date().toISOString(), status: "pending", trust: "information" };
    const ts = teamStore();
    await ts.setJSON("research-" + id, rec);
    let ix = []; try { ix = (await ts.get("research-index", { type: "json" })) || []; } catch (e) {}
    ix.unshift({ id, question: q, audience, at: rec.at, status: "pending" });
    await ts.setJSON("research-index", ix.slice(0, 200));
    let pend = []; try { pend = (await ts.get("research-pending", { type: "json" })) || []; } catch (e) {}
    pend.push(id); await ts.setJSON("research-pending", pend.slice(0, 20));
    let started = true; try { await startJobs(["buyer_report"]); } catch (e) { started = false; }
    return reply(200, { id, started }, origin);
  }
  if (b.action === "buyer_report_get") {
    const id = String(b.id || "").replace(/[^\w-]/g, "").slice(0, 40);
    if (!id) return reply(400, { error: "No report id." }, origin);
    let rec = null; try { rec = await teamStore().get("research-" + id, { type: "json" }); } catch (e) {}
    if (!rec) return reply(404, { error: "That report wasn't found." }, origin);
    return reply(200, { report: rec }, origin);
  }
  if (b.action === "buyer_report_list") {
    let ix = []; try { ix = (await teamStore().get("research-index", { type: "json" })) || []; } catch (e) {}
    return reply(200, { items: ix.slice(0, 40) }, origin);
  }

  // ---------- status: what is connected (never returns secrets) ----------
  // ---------- temporary: read the George dialer diagnostic Tania asked for (Nov 19) ----------
  if (b.action === "debug_george") {
    const d = await store.get("debug-george-" + today(), { type: "json" });
    return reply(200, { debug: d || null, note: d ? "" : "No run has reached George's plan window yet today -- check back once 8-9am or 12:30-1:45pm Pacific has passed." }, origin);
  }

  if (b.action === "status") {
    const counts = (await store.get("count-" + today(), { type: "json" })) || {};
    return reply(200, {
      keySet: hasKey, numbers: nums.length, live: liveOn(), dailyCap: cap(),
      agents: AGENTS.filter((a) => agentId(a)),
      languages: Object.fromEntries(AGENTS.filter((a) => agentId(a)).map((a) => [a, (ALLOWED_LANGS[a] || ["en"]).filter((l) => callAgentId(a, l))])),
      allowedLanguages: ALLOWED_LANGS,
      callsToday: Object.values(counts).reduce((s, n) => s + n, 0),
      budget: budgetSummary(await loadBudget(store))
    }, origin);
  }

  // ---------- monthly call budget: live usage, settings and Tania's override ----------
  if (b.action === "usage" || b.action === "usage_set" || b.action === "usage_override") {
    if (b.action === "usage_set" && b.settings) await store.setJSON("budget-settings", sanitizeBudget(b.settings));
    if (b.action === "usage_override") {
      const usd = Math.round(Number(b.usd) * 100) / 100;
      if (!(usd > 0 && usd <= 500)) return reply(400, { error: "Enter an amount between $1 and $500." }, origin);
      if (String(b.confirm || "").trim().toUpperCase() !== "APPROVE") return reply(400, { error: "Type APPROVE to confirm the extra spending." }, origin);
      const B0 = await loadBudget(store);
      B0.ledger.overrides = (B0.ledger.overrides || []).concat([{ usd, by: email, at: new Date().toISOString(), note: clean(b.note, 160) }]);
      await store.setJSON("usage-" + B0.ledger.cycle, B0.ledger);
    }
    let sync = null;
    if (b.sync !== false) { try { sync = await budgetSync(store, await allAgentIds(store)); } catch (e) { sync = { ok: false, why: e.message }; } }
    const B = await loadBudget(store);
    // which AI model each live agent runs on (read from Cartesia, so it is always current)
    const models = {};
    if (b.models && hasKey) for (const a of AGENTS) {
      const id = agentId(a); if (!id) continue;
      try {
        const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
        const m = (d.config || (d.agent && d.agent.config) || {}).model;
        models[a] = !m ? "Cartesia default" : typeof m === "string" ? m : clean(m.name || m.id || m.model || JSON.stringify(m), 120);
      } catch (e) { models[a] = "couldn't read: " + clean(e.message, 80); }
    }
    return reply(200, { settings: B.settings, summary: budgetSummary(B), sync, models }, origin);
  }

  // ---------- Do Not Call list (server side, shared by every device) ----------
  if (b.action === "dnc") {
    const list = (await store.get("dnc", { type: "json" })) || [];
    const n = e164(b.phone);
    if (b.add && n && !list.includes(n)) { list.push(n); await store.setJSON("dnc", list); }
    return reply(200, { count: list.length, listed: n ? list.includes(n) : false }, origin);
  }

  // ---------- auto-dial queue (dialed every minute by voice-autodial) ----------
  // ---------- Alek's callback calendar ----------
  // ---------- Rachel follow-ups: report emailed, no appointment yet → Rachel calls to set the 10-15 minute appointment ----------
  if (b.action === "followup_list" || b.action === "followup_add" || b.action === "followup_cancel" || b.action === "followup_update") {
    const team = getStore({ name: "team", consistency: "strong" });
    let list = (await store.get("rachel-followups", { type: "json" })) || [];
    let drafts = (await team.get("followups", { type: "json" })) || [];
    if (b.action === "followup_add") {
      const f = b.followup || {};
      const phone = e164(f.phone), st = clean(f.state, 2).toUpperCase();
      if (!phone) return reply(400, { error: "Add a valid US phone number." }, origin);
      if (!/^[A-Z]{2}$/.test(st)) return reply(400, { error: "Add the state (2 letters) so Rachel calls in their business hours." }, origin);
      // On-demand campaign (Tania, Dec 9 2026): a lead pushed from WorkPilot or typed by hand carries its OWN script for Rebecca.
      // Approving it makes it eligible for the automatic dialer (8 AM Pacific East Coast / 10 AM Pacific West Coast, Mon-Thu).
      const script = clean(f.script, 6000), wantApprove = f.approve === true, onDemand = f.source === "on-demand" || script.length >= 20;
      const dd = (x) => String(x || "").replace(/\D/g, "").slice(-10);
      const dup = list.find((x) => x.status === "scheduled" && dd(x.phone) === dd(phone));
      let when = Date.parse(f.callAt) || Date.now();
      if (wantApprove && !Date.parse(f.callAt)) when = Date.parse(nextRachelSlot(new Date(), st));
      const rec = { id: dup ? dup.id : "rf_" + crypto.randomBytes(5).toString("hex"), kind: f.kind === "advertising" ? "advertising" : "compliance", name: clean(f.name, 120), business: clean(f.business, 160), email: clean(f.email, 160), website: clean(f.website, 200), phone, state: st,
        note: clean(f.note, 600), callAt: new Date(Math.max(when, Date.now())).toISOString(), status: "scheduled", createdAt: dup ? dup.createdAt : new Date().toISOString() };
      if (onDemand) { rec.source = "on-demand"; if (f.wpLeadId) rec.wpLeadId = clean(f.wpLeadId, 80); }
      if (script.length >= 20) { rec.script = script; rec.preparedAt = new Date().toISOString(); }
      if (wantApprove && rec.script) { rec.approved = true; rec.approvedAt = new Date().toISOString(); }
      if (dup) Object.assign(dup, rec); else list.push(rec);
      if (Number.isInteger(f.draftIndex) && drafts[f.draftIndex]) { drafts[f.draftIndex].done = true; drafts[f.draftIndex].rachel = true; await team.setJSON("followups", drafts); }
      list = list.slice(-500); await store.setJSON("rachel-followups", list);
    }
    if (b.action === "followup_update") {
      const x = list.find((c) => c.id === clean(b.id, 60));
      if (!x) return reply(404, { error: "That follow-up wasn't found." }, origin);
      if (x.status !== "scheduled") return reply(409, { error: "That follow-up is already " + x.status + "." }, origin);
      const u = b.update || {};
      if (typeof u.script === "string") { const sc = clean(u.script, 6000); if (sc.length >= 20) { x.script = sc; x.preparedAt = new Date().toISOString(); } else { delete x.script; delete x.preparedAt; x.approved = false; delete x.approvedAt; } }
      if (typeof u.note === "string") x.note = clean(u.note, 600);
      if (u.kind === "advertising" || u.kind === "compliance") x.kind = u.kind;
      if (u.approve === true) {
        if (!String(x.script || "").trim()) return reply(409, { error: "Add the script Rebecca should follow first, then approve." }, origin);
        x.approved = true; x.approvedAt = new Date().toISOString();
        if (!(Date.parse(x.callAt) > Date.now())) x.callAt = nextRachelSlot(new Date(), x.state);
      } else if (u.approve === false) { x.approved = false; delete x.approvedAt; }
      await store.setJSON("rachel-followups", list);
    }
    if (b.action === "followup_cancel") {
      if (b.id) { const x = list.find((c) => c.id === b.id); if (x && x.status === "scheduled") { x.status = "cancelled"; await store.setJSON("rachel-followups", list); } }
      if (Number.isInteger(b.draftIndex) && drafts[b.draftIndex]) { drafts[b.draftIndex].done = true; await team.setJSON("followups", drafts); }
    }
    const pending = drafts.map((d, i) => Object.assign({ index: i }, d)).filter((d) => !d.done).slice(-40);
    return reply(200, { followups: list.slice().sort((x, y) => Date.parse(y.callAt) - Date.parse(x.callAt)).slice(0, 120), drafts: pending }, origin);
  }

  if (b.action === "callback_list" || b.action === "callback_add" || b.action === "callback_cancel") {
    let list = (await store.get("callbacks", { type: "json" })) || [];
    if (b.action === "callback_add") {
      const c = b.callback || {};
      const phone = e164(c.phone), when = Date.parse(c.callAt), st = clean(c.state, 2).toUpperCase();
      if (!phone) return reply(400, { error: "Add a valid US phone number." }, origin);
      if (!(when > Date.now() - 6e4)) return reply(400, { error: "Pick a date and time in the future." }, origin);
      if (!/^[A-Z]{2}$/.test(st)) return reply(400, { error: "Add the person's state (for their local time)." }, origin);
      if (String(c.script || "").trim().length < 10) return reply(400, { error: "Write what the agent should say (at least a sentence)." }, origin);
      const cbAgent = ["jenna", "jonathan", "rebecca"].includes(String(c.agent || "").toLowerCase()) ? String(c.agent).toLowerCase() : "alek";
      // Tania, Nov 23: Jonathan only ever calls back at a pre-booked time (Rachel, Jenna or Mariska set it up with
      // the prospect first) -- never double-book him. Reject a new slot within 20 minutes of one he already has.
      if (cbAgent === "jonathan") {
        const conflict = list.find((x) => x.agent === "jonathan" && x.status === "scheduled" && Math.abs(Date.parse(x.callAt) - when) < 20 * 60e3);
        if (conflict) return reply(409, { error: "Jonathan already has a call booked at " + conflict.callAt + " -- pick a time at least 20 minutes away." }, origin);
      }
      list.push({ id: "cb_" + crypto.randomBytes(5).toString("hex"), agent: cbAgent, name: clean(c.name, 120), business: clean(c.business, 160), phone, email: clean(c.email, 160).toLowerCase(), state: st, lineType: c.lineType === "cell" ? "cell" : "landline",
        consent: !!c.consent, callAt: new Date(when).toISOString(), subject: clean(c.subject, 160), script: String(c.script || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim().slice(0, cbAgent === "jenna" ? 2500 : cbAgent === "jonathan" ? 3000 : cbAgent === "rebecca" ? 2500 : 1300), lang: ["es", "pt"].includes(c.lang) ? c.lang : "en", status: "scheduled", createdAt: new Date().toISOString() });
      list = list.slice(-500);
      await store.setJSON("callbacks", list);
    }
    if (b.action === "callback_cancel") { const x = list.find((c) => c.id === b.id); if (x && x.status === "scheduled") { x.status = "cancelled"; await store.setJSON("callbacks", list); } }
    return reply(200, { callbacks: list.slice().sort((x, y) => Date.parse(x.callAt) - Date.parse(y.callAt)) }, origin);
  }


  // ---------- Eva hand-off (from WorkPilot): Eva emailed the audit → the right caller follows up ----------
  // Tania, Nov 7: callers wait 24 hours after Eva's email, never call after 6 PM New York time (voice-autodial),
  // and get everything Eva knew: when the email went out, who was spoken to, what was said, the website findings.
  // Doctors → Monica, attorneys → George, advertising (WebSwan Media Network) → Mariska Verna (key "rebecca" in code, reusing her old Cartesia instrument). Tania can pick another caller.
  if (b.action === "eva_handoff" || b.action === "eva_handoff_list") {
    const log = (await store.get("eva-handoffs", { type: "json" })) || [];
    if (b.action === "eva_handoff_list") return reply(200, { handoffs: log.slice(-100).reverse() }, origin);
    const x = b.lead || {};
    const phone = e164(x.phone), st = clean(x.state, 2).toUpperCase();
    if (!phone) return reply(400, { error: "This lead has no valid US phone number, so no caller can follow up." }, origin);
    if (!/^[A-Z]{2}$/.test(st)) return reply(400, { error: "Add the lead's state (2 letters) so the caller calls in their business hours." }, origin);
    const txt = (x.industry || "") + " " + (x.business || "") + " " + (x.kind || "");
    // Tania, Nov 23: "George needs to be my Spanish for attorneys AND Latino doctors too, he will call both" --
    // a Spanish-speaking/Latino doctor lead with no agent explicitly picked now defaults to George too, same as
    // an attorney lead already did, instead of falling through to Monica.
    const latino = x.lang === "es" || /latino|hispanic|spanish[- ]speaking|habla español|se habla español/i.test(txt + " " + (x.notes || "") + " " + (x.reply || ""));
    const want = String(x.agent || "").toLowerCase();
    const agent = ["monica", "george", "rebecca", "alek"].includes(want) ? want
      : /advertis|media network|wsmn|directory|new patients|new clients/i.test(x.kind || "") ? "rebecca"
      : /attorney|lawyer|law firm|\blaw\b|legal|esq/i.test(txt) ? "george"
      : latino ? "george" : "monica";
    const sentAt = Date.parse(x.emailSentAt) || Date.now();
    const notBefore = sentAt + 24 * 3600e3;
    const day = new Date(sentAt).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
    const caller = clean(x.spokeBy, 40) || "Tania";
    const media = x.kind === "newpatients" || agent === "rebecca";
    const who = /attorney|lawyer|law firm|\blaw\b|legal|esq/i.test(txt) ? "clients" : "patients";
    const facts = media ? [
      `FOLLOW-UP CALL. Eva from WebSwan Media Network emailed ${clean(x.email, 120) || "the practice"} on ${day} (subject: "${clean(x.subject, 120) || "Are you still accepting new " + who + "?"}"). The email said our new platform features qualified practices that are open for new ${who}, that we checked their Google reviews and they pre-qualify for visibility to get new ${who}, and that you (Mariska Verna) would call to set a 10-minute appointment with the person in charge.`,
      x.reply && `They replied to Eva: "${clean(x.reply, 300)}". Start from what they said.`,
      x.spokeWith && `${caller} spoke with ${clean(x.spokeWith, 60)} at the office${x.spokeWhen ? " on " + clean(x.spokeWhen, 40) : ""}: ask for ${clean(x.spokeWith, 60)} by name.`,
      x.contact && `Person in charge: ${clean(x.contact, 80)}.`,
      Array.isArray(x.ads) && x.ads.length && `They run Google Ads / pay-per-click (${x.ads.slice(0, 3).map((a) => clean(a, 40)).join(", ")}).`,
      `Goal: book the 10-minute appointment with Tania. Talk about getting NEW ${who}, never "your ${who}". If they have questions, offer Rachel.`
    ].filter(Boolean).join(" ") : [
      x.reply && `They replied to the email: "${clean(x.reply, 300)}". Start from what they said.`,
      `FOLLOW-UP CALL. Tania emailed the website audit report to ${clean(x.email, 120) || "the practice"} on ${day}${x.subject ? ' (subject: "' + clean(x.subject, 120) + '")' : ""}${Array.isArray(x.files) && x.files.length ? ", with " + x.files.map((f) => clean(f, 60)).join(" and ") + " attached" : ""}.`,
      x.spokeWith && `${caller} spoke with ${clean(x.spokeWith, 60)} at the office${x.spokeWhen ? " on " + clean(x.spokeWhen, 40) : ""}: ask for ${clean(x.spokeWith, 60)} by name.`,
      x.said && `What they said on the last call: ${clean(x.said, 220)}.`,
      x.contact && `Person in charge: ${clean(x.contact, 80)}.`,
      Array.isArray(x.findings) && x.findings.length && `Website findings in the report: ${x.findings.slice(0, 4).map((f) => clean(f, 120)).join("; ")}.`,
      "Goal: confirm they received the email, then book the 10-minute appointment with Tania (Alek can also set it up). If they have questions about the report, offer Rachel."
    ].filter(Boolean).join(" ");
    const q = (await store.get("queue", { type: "json" })) || { settings: {}, leads: [], paused: true };
    const item = { id: clean(x.id, 60) || "eva_" + crypto.randomBytes(4).toString("hex"), name: clean(x.contact || x.spokeWith, 120), business: clean(x.business, 160), phone, state: st, agent, lang: "en", mode: agent === "alek" || agent === "rebecca" ? "floating" : "selling", task: agent === "alek" ? facts.slice(0, 1500) : agent === "rebecca" ? facts.replace(/\(Mariska Verna\)/g, "(Rebecca)").slice(0, 1500) : "",
      findings: facts.slice(0, 900), campaign: "Eva follow-up (" + agent + ")", status: "queued", addedAt: Date.now(), notBefore, followup: true, emailSentAt: new Date(sentAt).toISOString() };
    const same = q.leads.find((l) => l.status === "queued" && e164(l.phone) === phone);
    if (same) Object.assign(same, item, { id: same.id || item.id }); else q.leads.push(item);
    if (q.leads.length > 2000) q.leads = q.leads.slice(-2000);
    await store.setJSON("queue", q);
    log.push({ at: new Date().toISOString(), by: email, business: item.business, phone, state: st, agent, notBefore: new Date(notBefore).toISOString(), updated: !!same });
    await store.setJSON("eva-handoffs", log.slice(-500));
    return reply(200, { ok: true, agent, notBefore: new Date(notBefore).toISOString(), updated: !!same, paused: !!q.paused }, origin);
  }

  // ---------- Cold-call hand-off from WorkPilot: Tania pushes a lead straight to an agent's call list ----------
  // Not a follow-up (no email was sent): the agent runs its normal first-call script with Tania's WorkPilot
  // notes as context (name, practice, state, phone, comment). Doctors → Monica, attorneys → George,
  // advertising → Mariska Verna (key "rebecca"), Spanish → Alek, but Tania picks the agent in WorkPilot.
  if (b.action === "workpilot_call") {
    const x = b.lead || {};
    const phone = e164(x.phone), st = clean(x.state, 2).toUpperCase();
    if (!phone) return reply(400, { error: "This lead has no valid US phone number." }, origin);
    if (!/^[A-Z]{2}$/.test(st)) return reply(400, { error: "Add the lead's state (2 letters) so the agent calls in their business hours." }, origin);
    // Tania, Nov 19: no lead without a real name goes to any agent, period. If all we have is a bare category
    // (“dentist”) or the phone number sitting in the name field, park it in the Needs Info queue instead of
    // either silently calling a stranger or just bouncing the push with no trace.
    const nameCandidate = clean(x.contact || x.name || x.business, 160);
    if (!usableName(nameCandidate)) {
      try {
        const needs = (await store.get("needs-info", { type: "json" })) || [];
        needs.push({ at: new Date().toISOString(), by: email, lead: x, agent: want, reason: "no usable name (saw: \"" + (nameCandidate || "blank") + "\")" });
        await store.setJSON("needs-info", needs.slice(-500));
      } catch (e) {}
      return reply(400, { error: "This lead has no real name on file (just \"" + (nameCandidate || "blank") + "\") — it can't be sent to any agent. Sent to the Needs Info queue instead so Sebastien can research it." }, origin);
    }
    const want = String(x.agent || "").toLowerCase();
    // Jonathan, Nov 23: Tania sometimes hands him a one-off number/lead herself (not through the Eva/Rachel
    // pipeline) to try personally, same push-to-queue path as Monica/George/Mariska -- never Sebastien, who
    // doesn't take outbound calls.
    // Tania, Dec 4 2026: Alek is retired -- he no longer receives leads here, manually or otherwise.
    if (!["monica", "george", "rebecca", "jenna", "jonathan"].includes(want)) return reply(400, { error: "Pick an agent: Monica, George, Rebecca, Jenna or Jonathan." }, origin);
    const agent = want, lang = LANGS[x.lang] ? x.lang : "en";
    const contact = clean(x.contact || x.name, 120), business = clean(x.business, 160);
    const notes = clean(x.notes || x.findings || x.comment, TASKED(want) ? 2500 : 820);
    const facts = [
      contact && ("Who to ask for: " + contact + "."),
      notes && ("Tania's notes from WorkPilot (what happened before / what to say): " + notes),
      "This is a first cold call — no email was sent, so run your normal opening and do not say you are following up on an email.",
    ].filter(Boolean).join(" ").slice(0, 900);
    const q = (await store.get("queue", { type: "json" })) || { settings: {}, leads: [], paused: true };
    // Tania, Nov 12: Alek runs on a floating task, and WorkPilot's notes ARE that task. Before this the push said "sent with your notes" and Alek could never dial it ("Give Alek his script").
    // Tania, Nov 16: a document attached in WorkPilot (its text, read there) goes into Jenna's brief for this call.
    const doc = agent === "jenna" && x.doc && typeof x.doc === "object" ? { name: clean(x.doc.name, 120) || "document", text: String(x.doc.text || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 6000) } : null;
    const docPart = doc && doc.text.length >= 20 ? "\n\nDOCUMENT TANIA ATTACHED FOR THIS CALL (\u201c" + doc.name + "\u201d). Read it before you dial and use what it says as facts for this call; never read it aloud word for word and never invent anything it does not say:\n" + doc.text : "";
    const alekTask = TASKED(agent) ? (String(notes || "").slice(0, agent === "jenna" ? 2500 : 1500) + docPart) : "";
    if (TASKED(agent) && alekTask.length < 10) return reply(400, { error: (agent === "jenna" ? "Jenna" : "Alek") + " needs your notes as the brief for this call (at least a sentence). Add them on the lead in WorkPilot and push again." }, origin);
    // Tania, Nov 12: Jenna (always) and Alek (when she asks for the call now) are dialled from the callback calendar, which runs
    // every 5 minutes inside calling hours. Neither of them ever sits in the auto-dial queue.
    // Dec 6 2026 fix: Jonathan belongs here too. voice-autodial.mjs (which drains q.leads below) has never
    // recognized "jonathan" as an agent -- only alek-callbacks.mjs dials him, and only from the "callbacks"
    // store. Before this fix, a manual WorkPilot push to Jonathan silently landed in q.leads and would never
    // be dialed; found while verifying the pipeline for Tania's own test-call sequence (her number, 4156189200).
    if (agent === "jenna" || agent === "jonathan" || (agent === "alek" && x.callNow === true)) {
      const list = (await store.get("callbacks", { type: "json" })) || [];
      const url = clean(x.url, 200);
      // Dec 7 2026: keep the WorkPilot lead id on the callback (WorkPilot sends 'wp-' + lead.id; the Firestore doc id is the part after
      // 'wp-') so alek-callbacks.mjs can send it as metadata.leadId / lead_id and the AI-call sync writes the call onto THAT lead.
      const wpLeadId = clean(stripWpPrefix(x.id), 80);
      const cb = { id: "cb_" + crypto.randomBytes(5).toString("hex"), agent, name: contact, business, phone, state: st, lineType: "landline", consent: false, warm: true,
        callAt: new Date().toISOString(), subject: clean(x.subject, 160) || "Lead from Tania" + (url ? " (website: " + url + ")" : ""), script: alekTask, docName: docPart ? doc.name : undefined, lang: ["es", "pt"].includes(lang) ? lang : "en", status: "scheduled", createdAt: new Date().toISOString(), ...(wpLeadId ? { wpLeadId } : {}) };
      // Dec 7 2026 duplicate-call fix: a second push for the same number + same agent while the first is still "scheduled" (or "dialing")
      // updates that entry instead of queueing a second call (Jenna called 3157350131 twice back to back).
      const dupCb = findActiveCallback(list, agent, phone);
      if (dupCb) {
        if (dupCb.status === "scheduled") Object.assign(dupCb, { name: contact, business, state: st, subject: cb.subject, script: alekTask, docName: cb.docName, lang: cb.lang, ...(wpLeadId ? { wpLeadId } : {}) });
        await store.setJSON("callbacks", list.slice(-500));
        const logD = (await store.get("eva-handoffs", { type: "json" })) || [];
        logD.push({ at: new Date().toISOString(), by: email, business, phone, state: st, agent, campaign: "WorkPilot call request", updated: true, deduped: true });
        await store.setJSON("eva-handoffs", logD.slice(-500));
        return reply(200, { ok: true, agent, scheduled: true, deduped: true, updated: true, callbackId: dupCb.id, callAt: dupCb.callAt, inProgress: dupCb.status === "dialing", docAttached: docPart ? doc.name : null }, origin);
      }
      list.push(cb);
      await store.setJSON("callbacks", list.slice(-500));
      const log0 = (await store.get("eva-handoffs", { type: "json" })) || [];
      log0.push({ at: new Date().toISOString(), by: email, business, phone, state: st, agent, campaign: "WorkPilot call request", updated: false });
      await store.setJSON("eva-handoffs", log0.slice(-500));
      return reply(200, { ok: true, agent, scheduled: true, callbackId: cb.id, callAt: cb.callAt, docAttached: docPart ? doc.name : null }, origin);
    }
    // Tania, Dec 7 2026: a WorkPilot push to Rebecca carries Tania's notes as Rebecca's per-call floating brief (she has
    // no campaign on a push, and the campaign gate would reject "WorkPilot push (rebecca)" as unknown). No notes, no push.
    const rbPushBrief = agent === "rebecca" ? clean(x.notes || x.findings || x.comment, 1500) : "";
    if (agent === "rebecca" && !rebeccaBriefOk(rbPushBrief)) return reply(400, { error: "Rebecca needs your notes as the script/brief for this call (at least a sentence). Add them on the lead in WorkPilot and push again." }, origin);
    const item = { id: clean(x.id, 60) || "wp_" + crypto.randomBytes(4).toString("hex"), name: contact || business, business, phone, state: st, agent, lang, mode: agent === "alek" || rbPushBrief ? "floating" : "selling", task: rbPushBrief || alekTask,
      findings: facts, campaign: "WorkPilot push (" + agent + ")", status: "queued", addedAt: Date.now() };
    const same = q.leads.find((l) => l.status === "queued" && e164(l.phone) === phone);
    if (same) Object.assign(same, item, { id: same.id || item.id }); else q.leads.push(item);
    if (q.leads.length > 2000) q.leads = q.leads.slice(-2000);
    await store.setJSON("queue", q);
    const log = (await store.get("eva-handoffs", { type: "json" })) || [];
    log.push({ at: new Date().toISOString(), by: email, business, phone, state: st, agent, campaign: "WorkPilot push", updated: !!same });
    await store.setJSON("eva-handoffs", log.slice(-500));
    return reply(200, { ok: true, agent, updated: !!same, paused: !!q.paused }, origin);
  }

  // ---------- Tania, Nov 16: put the attorney leads she just sent from Prospector to WorkPilot into George's queue ----------
  // Nov 23: George also takes Latino/Spanish-speaking doctor leads now (only: "doctor"), same import, same queue.
  // { action: "wp_prospector_import", hours: 12, agent: "george", lang: "es", only: "attorney"|"doctor", dry: true|false }
  if (b.action === "wp_prospector_import") {
    const agent = AGENTS.includes(String(b.agent || "").toLowerCase()) ? String(b.agent).toLowerCase() : "george";
    const lang = LANGS[b.lang] ? b.lang : "en";
    let list; try { list = await recentProspectorLeads(Math.max(1, Math.min(72, Number(b.hours) || 12))); } catch (e) { return reply(502, { error: "Couldn't read WorkPilot: " + e.message }, origin); }
    const ATTY = /attorney|lawyer|law firm|law office|legal|esq|abogad/i;
    const DOCTOR = /doctor|physician|dentist|dental|clinic|medical|chiropract|orthoped|dermatolog|podiatr|\bmd\b|\bdds\b|\bdo\b|médic/i;
    const only = String(b.only || "");
    const pick = only === "attorney" ? list.filter((l) => ATTY.test([l.industry, l.business, l.name, l.comment].join(" ")))
      : only === "doctor" ? list.filter((l) => DOCTOR.test([l.industry, l.business, l.name, l.comment].join(" ")))
      : list;
    const campaignLabel = only === "doctor" ? "Website compliance · doctors (from Prospector)" : only === "attorney" ? "Website compliance · attorneys (from Prospector)" : "Website compliance (from Prospector)";
    const stateOf = (l) => { const m = String(l.comment || "").match(/,\s*([A-Z]{2})(?:,\s*\d{5}(?:-\d{4})?)?\s*$/m) || String(l.comment || "").match(/\b([A-Z]{2})\s+\d{5}\b/); return m ? m[1] : ""; };
    const q = (await store.get("queue", { type: "json" })) || { settings: {}, leads: [], paused: true };
    const have = new Set(q.leads.filter((l) => l.status === "queued").map((l) => e164(l.phone)));
    const added = [], skipped = [];
    for (const l of pick) {
      const phone = e164(l.phone), st = stateOf(l);
      if (!phone) { skipped.push(l.business + ": no valid phone"); continue; }
      if (!/^[A-Z]{2}$/.test(st)) { skipped.push(l.business + ": no state found"); continue; }
      if (have.has(phone)) { const ex = q.leads.find((x) => x.status === "queued" && e164(x.phone) === phone); if (ex && !b.dry) { ex.agent = agent; ex.lang = lang; ex.addedAt = Date.now(); } added.push(l.business + " (already queued, moved to " + agent + ")"); continue; }
      const issues = (String(l.comment || "").match(/Website issues:[^\n]*/) || [""])[0];
      const item = { id: "wp_" + String(l.id).replace(/[^\w-]/g, "").slice(0, 50), name: clean(l.name, 120), business: clean(l.business, 160), phone, state: st, agent, lang, mode: "selling", task: "",
        findings: clean([l.website ? "Website: " + l.website : "", issues, l.social ? "Social media: " + l.social : ""].filter(Boolean).join(" · "), 900), campaign: campaignLabel, status: "queued", addedAt: Date.now() };
      if (!b.dry) q.leads.push(item);
      have.add(phone); added.push(l.business);
    }
    if (!b.dry) await store.setJSON("queue", q);
    return reply(200, { ok: true, dry: !!b.dry, found: list.length, matched: pick.length, attorneys: pick.length, added: added.length, addedNames: added.slice(0, 60), skipped }, origin);
  }

  // Tania, Dec 27 2026: "Refill from campaign" on the new Rebecca On-Demand page (batch mode) -- returns the
  // real stored script for a campaign key so the Script field can be pre-filled, editable, never invented here.
  // Tania, Dec 27 2026: reusable per-agent special-instruction+timeframe override (special-notes.mjs), starting
  // with Rachel's profile. "get" powers the status line on her Agents-page editor; "set"/"clear" are Save/Clear.
  // Generalized by agent key from day one so Jenna/George/Rebecca/Jonathan can use the exact same three actions
  // later with zero new backend work -- only their own UI needs to grow a field.
  if (b.action === "special_note_get") {
    const agent = String(b.agent || "").toLowerCase();
    if (!agent) return reply(400, { error: "agent required" }, origin);
    const note = await getSpecialNote(agent).catch(() => null);
    return reply(200, { note }, origin);
  }
  if (b.action === "special_note_set") {
    const agent = String(b.agent || "").toLowerCase();
    if (!agent) return reply(400, { error: "agent required" }, origin);
    try { const note = await setSpecialNote(agent, b.text, b.timeframe); return reply(200, { note }, origin); }
    catch (e) { return reply(400, { error: String(e.message || e) }, origin); }
  }
  if (b.action === "special_note_clear") {
    const agent = String(b.agent || "").toLowerCase();
    if (!agent) return reply(400, { error: "agent required" }, origin);
    await clearSpecialNote(agent);
    return reply(200, { ok: true }, origin);
  }
  if (b.action === "offer_script") {
    const agent = String(b.agent || "").toLowerCase();
    if (String(b.offer || "") === "donor_trust" && ["jenna", "george", "rebecca"].includes(agent)) {
      const script = donorTrustTask(agent === "jenna" ? "Jenna" : agent === "george" ? "George" : "Rebecca", "").trim();
      return reply(200, { script }, origin);
    }
    const offerFn = agent === "jenna" ? jennaOfferTask : agent === "george" ? georgeOfferTask : agent === "rebecca" ? rebeccaOfferScript : null;
    if (!offerFn) return reply(400, { error: "No campaign scripts for that agent." }, origin);
    const script = offerFn(String(b.offer || ""), {}, "").trim();
    return reply(200, { script }, origin);
  }
  if (b.action === "queue_get" || b.action === "queue_set") {
    const q = (await store.get("queue", { type: "json" })) || { settings: { days: ["mon", "tue", "wed", "thu"], start: "08:00", end: "09:00", start2: "13:00", end2: "14:00", tz: "America/Los_Angeles", perWindow: 25, agent: "rebecca", perMinute: 1 }, leads: [], paused: true };
    if (b.action === "queue_set") {
      const s = b.settings;
      if (s) {
        const days = (Array.isArray(s.days) ? s.days : []).filter((d) => ["mon", "tue", "wed", "thu"].includes(d)); // Tania, Nov 7: no Friday campaign calls
        const hm = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || "")) ? String(v) : null;
        const start = hm(s.start), end = hm(s.end), start2 = hm(s.start2), end2 = hm(s.end2);
        if (!start || !end || end <= start) return reply(400, { error: "Pick a start and end time (end after start)." }, origin);
        if ((start2 || end2) && (!start2 || !end2 || end2 <= start2 || (start2 < end && end2 > start))) return reply(400, { error: "The second window needs a start and end, and can't overlap the first." }, origin);
        const tz = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles"].includes(s.tz) ? s.tz : "America/New_York";
        q.settings = { days, start, end, start2: start2 || "", end2: end2 || "", tz, perWindow: Math.max(0, Math.min(300, parseInt(s.perWindow, 10) || 0)), agent: AGENTS.includes(String(s.agent || "").toLowerCase()) ? String(s.agent).toLowerCase() : "rebecca", perMinute: Number(s.perMinute) === 0.5 ? 0.5 : Math.max(1, Math.min(5, parseInt(s.perMinute, 10) || 1)) };
      }
      if (typeof b.paused === "boolean") { q.paused = b.paused; if (!b.paused) delete q.pauseReason; }
      if (b.clear === "all") q.leads = [];
      if (b.clear === "done") q.leads = q.leads.filter((l) => l.status === "queued");
      // Tania, Nov 12: targeted removal, so one agent's queue can be cleaned without touching the others'.
      if (Array.isArray(b.removeIds) && b.removeIds.length) { const rm = new Set(b.removeIds.slice(0, 2000).map((v) => String(v))); q.leads = q.leads.filter((l) => !rm.has(String(l.id))); }
      if (b.clearAgent) { const ag = String(b.clearAgent).toLowerCase(); if (AGENTS.includes(ag)) q.leads = q.leads.filter((l) => !(l.status === "queued" && String(l.agent || "").toLowerCase() === ag)); }
      // Tania, Nov 21: "a box to tick on or off for the agents ... so they don't call" for a day, a week, or a few days.
      // b.silenceAgent = { agent, until } silences that agent through end of `until` (YYYY-MM-DD, her own time zone);
      // b.unsilenceAgent = agent name clears it early. Checked by callerAllowed()/agentSilencedToday() everywhere a
      // call could go out (campaigns, Alek callbacks, Rachel follow-ups, Jennifer), independent of the weekly plan.
      if (b.silenceAgent && typeof b.silenceAgent === "object") {
        const ag = String(b.silenceAgent.agent || "").toLowerCase();
        const until = /^\d{4}-\d{2}-\d{2}$/.test(String(b.silenceAgent.until || "")) ? String(b.silenceAgent.until) : "";
        if (AGENTS.includes(ag) && until) { q.silencedAgents = q.silencedAgents || {}; q.silencedAgents[ag] = until; }
      }
      if (b.unsilenceAgent) { const ag = String(b.unsilenceAgent).toLowerCase(); if (q.silencedAgents) delete q.silencedAgents[ag]; }
      if (Array.isArray(b.add)) {
        // Dec 9 2026: also refuse a number that was already called in the last 30 days (not just ones waiting), so a re-pasted list can't re-queue it.
        const have = new Set(q.leads.filter((l) => l.status === "queued" || (l.status === "called" && Date.now() - (l.calledAt || 0) < 30 * 864e5)).map((l) => e164(l.phone)));
        for (const x of b.add.slice(0, 1000)) {
          const phone = e164(x && x.phone), st = clean(x && x.state, 2).toUpperCase();
          if (!phone || have.has(phone) || !/^[A-Z]{2}$/.test(st)) continue;
          const ag = String((x && x.agent) || "").toLowerCase();
          const vert = clean(x && x.vertical, 20).toLowerCase();
          const campaign = clean(x.campaign, 120);
          // Tania, Dec 27 2026: Donor Trust & Compliance Audit and George's Restaurant/Non-profit Compliance placeholders are
          // hand-picked, one call at a time, on the on-demand pages' Individual mode only -- this queue feeds the
          // scheduled auto-dialer (voice-autodial.mjs), so neither may ever be queued, whatever the UI sent.
          if (campaign === "donor_trust" || campaign === "restaurant_compliance" || campaign === "nonprofit_compliance") continue;
          q.leads.push({ id: clean(x.id, 60), name: clean(x.name, 120), business: clean(x.business, 160), phone, state: st, agent: AGENTS.includes(ag) ? ag : "", lang: LANGS[x.lang] ? x.lang : "en", mode: x.mode === "floating" ? "floating" : "selling", task: String(x.task || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim().slice(0, 2000), findings: clean(x.findings, 900), campaign, vertical: vert || undefined, status: "queued", addedAt: Date.now() });
          have.add(phone);
        }
        if (q.leads.length > 2000) q.leads = q.leads.slice(-2000);
      }
      // Tania, Nov 29: tag already-queued leads with a vertical override, without having to remove and
      // re-add them (and without colliding with the phone-based dedupe in b.add above). Used to keep
      // George's pre-existing NY/FL law-firm leads reading his "lawyer" script once his standing-plan
      // window defaults switched over to the Puerto Rico doctor/SwanDesk verticals on Dec 1.
      if (b.setVertical && typeof b.setVertical === "object") {
        const ag = String(b.setVertical.agent || "").toLowerCase();
        const vert = clean(b.setVertical.vertical, 20).toLowerCase();
        const ids = Array.isArray(b.setVertical.ids) ? new Set(b.setVertical.ids.map(String)) : null;
        if (AGENTS.includes(ag) && vert) {
          for (const l of q.leads) {
            if (l.status === "queued" && String(l.agent || "").toLowerCase() === ag && (!ids || ids.has(String(l.id)))) l.vertical = vert;
          }
        }
      }
      await store.setJSON("queue", q);
    }
    const n = (k) => q.leads.filter((l) => l.status === k).length;
    if (b.summary === true) { // read-only: counts by agent / vertical / status (the full list is too long to send)
      const by = {}; for (const l of q.leads) { const k = (l.agent || "?") + "|" + (l.vertical || "?") + "|" + (l.lang || "en") + "|" + l.status; by[k] = (by[k] || 0) + 1; }
      return reply(200, { total: q.leads.length, by }, origin);
    }
    return reply(200, { settings: q.settings, paused: !!q.paused, pauseReason: q.pauseReason || "", lastRun: q.lastRun || null, silencedAgents: q.silencedAgents || {}, counts: { queued: n("queued"), called: n("called"), skipped: n("skipped"), error: n("error") },
      leads: q.leads.slice(-300).map((l) => ({ id: l.id, name: l.name, business: l.business, state: l.state, agent: l.agent, lang: l.lang || "en", vertical: l.vertical || "", status: l.status, note: l.note || "", callId: l.callId || "", calledAt: l.calledAt || null, followup: !!l.followup, notBefore: l.notBefore || null, emailSentAt: l.emailSentAt || null })) }, origin);
  }


  // ---------- calendar booking settings (Tania's Google Calendar via her Apps Script) ----------
  if (b.action === "cal_get" || b.action === "cal_set" || b.action === "cal_test") {
    let calSecret = await store.get("cal-secret");
    if (!calSecret) { calSecret = crypto.randomBytes(24).toString("base64url"); await store.set("cal-secret", calSecret); }
    let cal = sanitizeCal(await store.get("calendar", { type: "json" }));
    if (b.action === "cal_set" && b.calendar) {
      const raw = String(b.calendar.scriptUrl || "").trim();
      if (raw && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(raw)) return reply(400, { error: "That isn't an Apps Script web app link. It should start with https://script.google.com/macros/s/ and end with /exec." }, origin);
      cal = sanitizeCal(Object.assign({}, cal, b.calendar));
      await store.setJSON("calendar", cal);
    }
    const out = { calendar: cal, script: scriptCode(calSecret), bookings: ((await store.get("bookings", { type: "json" })) || []).slice(0, 50) };
    if (b.action === "cal_test") {
      try {
        const ping = await callScript(cal, calSecret, { action: "ping" });
        const busy = (await callScript(cal, calSecret, Object.assign({ action: "busy" }, busyWindow(cal)))).busy;
        out.test = { ok: true, account: ping.account, calendar: ping.calendar, next: pickChoices(openSlots(cal, busy), cal.tz).map((s) => say(s, cal.tz)) };
      } catch (e) { out.test = { ok: false, error: e.message }; }
    }
    return reply(200, out, origin);
  }

  if (!hasKey) return reply(503, { error: "Cartesia isn't connected yet. Add CARTESIA_API_KEY in Netlify, then redeploy." }, origin);


  // ---------- connect calendar tools + safety switches to the Cartesia agents ----------
  if (b.action === "agent_setup") {
    let toolSecret = await store.get("tool-secret");
    if (!toolSecret) { toolSecret = crypto.randomBytes(32).toString("base64url"); await store.set("tool-secret", toolSecret); }
    const auth = { mode: "bearer", token: { type: "secret", secret_value: toolSecret } };
    const defs = [
      { key: "slots", body: { type: "webhook", name: "check_availability", description: "Get Tania's open times for a 10-minute onboarding call. Use it as soon as the doctor or attorney agrees to a call with Tania, before suggesting any day or time.", pre_tool_speech: "auto", execution_mode: "immediate", response_timeout_secs: 20,
          api_schema: { url: TOOLS_URL, method: "GET", query_params_schema: { properties: { action: { type: "string", constant_value: "slots" }, lead_state: { type: "string", dynamic_variable: "lead_state" } } }, authentication: auth } } },
      { key: "book", body: { type: "webhook", name: "book_appointment", description: "Book the onboarding call on Tania's calendar after the person picks one of the times from check_availability. Never book a time that did not come from check_availability.", pre_tool_speech: "auto", execution_mode: "immediate", response_timeout_secs: 25,
          api_schema: { url: TOOLS_URL, method: "POST", request_body_schema: { type: "object", properties: {
            action: { type: "string", constant_value: "book" },
            slot_id: { type: "string", description: "The exact slot_id of the time they chose, copied from check_availability." },
            contact_name: { type: "string", description: "Name of the doctor or attorney Tania will speak with." },
            practice_name: { type: "string", description: "Name of the practice or law firm." },
            email: { type: "string", description: "Best email for the calendar invitation, spelled out and confirmed with them. Empty if they would not give one." },
            notes: { type: "string", description: "Anything useful Tania should know, in one or two sentences." },
            lead_state: { type: "string", dynamic_variable: "lead_state" },
            lead_id: { type: "string", dynamic_variable: "lead_id" },
            call_id: { type: "string", dynamic_variable: "system__conversation_id" },
            lead_phone: { type: "string", dynamic_variable: "system__called_number" }
          }, required: ["slot_id"] }, authentication: auth } } }
      // Tania, Dec 17 2026: Jonathan's own copy of the book tool -- everything else about it is identical to
      // "book" above, but it carries a fixed, trustworthy booked_by field Cartesia always sends as "jonathan"
      // for HIS calls specifically (a constant_value, never guessed from the call content). This is what lets
      // voice-tools.mjs's book handler know "this appointment-with-Tania booking came from Jonathan's own
      // call" instead of having to guess from keywords in the notes -- see the fix note there for why that
      // guess used to misclassify his compliance-topic bookings as "appointment with Jonathan" (never orange).
      // Registered as its own distinct Cartesia tool (different name, so it never collides/dedupes with "book"
      // above) and given to Jonathan ONLY, in TOOLSET below -- Rebecca/Rachel-outbound/Alek keep using the
      // shared "book" tool exactly as before, completely unaffected by this change.
      ,{ key: "bookJon", body: { type: "webhook", name: "book_appointment_with_tania", description: "Book the appointment with Tania on her calendar once they agree to meet with her, after they pick one of the times from check_availability. Never book a time that did not come from check_availability.", pre_tool_speech: "auto", execution_mode: "immediate", response_timeout_secs: 25,
          api_schema: { url: TOOLS_URL, method: "POST", request_body_schema: { type: "object", properties: {
            action: { type: "string", constant_value: "book" },
            booked_by: { type: "string", constant_value: "jonathan" },
            slot_id: { type: "string", description: "The exact slot_id of the time they chose, copied from check_availability." },
            contact_name: { type: "string", description: "Name of the doctor or attorney Tania will speak with." },
            practice_name: { type: "string", description: "Name of the practice or law firm." },
            email: { type: "string", description: "Best email for the calendar invitation, spelled out and confirmed with them. Empty if they would not give one." },
            notes: { type: "string", description: "Anything useful Tania should know, in one or two sentences." },
            lead_state: { type: "string", dynamic_variable: "lead_state" },
            lead_id: { type: "string", dynamic_variable: "lead_id" },
            call_id: { type: "string", dynamic_variable: "system__conversation_id" },
            lead_phone: { type: "string", dynamic_variable: "system__called_number" }
          }, required: ["slot_id"] }, authentication: auth } } }
      ,{ key: "slotsIn", body: { type: "webhook", name: "check_calendar", description: "Get Tania's open times for a 10-minute call. Use it as soon as the caller wants an appointment with Tania, before suggesting any day or time.", pre_tool_speech: "auto", execution_mode: "immediate", response_timeout_secs: 20,
          api_schema: { url: TOOLS_URL, method: "GET", query_params_schema: { properties: { action: { type: "string", constant_value: "slots" }, state: { type: "string", description: "The caller's US state as 2 letters (like NY or CA) if you know it; otherwise leave empty." } } }, authentication: auth } } }
      ,{ key: "bookIn", body: { type: "webhook", name: "book_call", description: "Book the 10-minute call on Tania's calendar after the caller picks one of the times from check_calendar. Never book a time that did not come from check_calendar.", pre_tool_speech: "auto", execution_mode: "immediate", response_timeout_secs: 25,
          api_schema: { url: TOOLS_URL, method: "POST", request_body_schema: { type: "object", properties: {
            action: { type: "string", constant_value: "book" },
            slot_id: { type: "string", description: "The exact slot_id of the time they chose, copied from check_calendar." },
            contact_name: { type: "string", description: "The caller's name." },
            practice_name: { type: "string", description: "Name of the practice, law firm or business." },
            email: { type: "string", description: "Best email for the calendar invitation, confirmed with them. Empty if they would not give one." },
            lead_phone: { type: "string", description: "The caller's best phone number, confirmed with them." },
            lead_state: { type: "string", description: "The caller's US state as 2 letters if known." },
            notes: { type: "string", description: "What they want to talk about, in one or two sentences." }
          }, required: ["slot_id"] }, authentication: auth } } }
      ,{ key: "provider", body: { type: "webhook", name: "lookup_provider", description: "Look up a doctor or attorney in the WebSwan Media Network directory: specialty, location, phone, languages, insurance, whether they take new patients or clients. Use it as soon as you know which provider the call is about, by provider code if you have one, otherwise by name.", pre_tool_speech: "auto", execution_mode: "immediate", response_timeout_secs: 15,
          api_schema: { url: TOOLS_URL, method: "POST", request_body_schema: { type: "object", properties: {
            action: { type: "string", constant_value: "provider" },
            provider_name: { type: "string", description: "The doctor's or attorney's name, or the practice name, as the caller said it." },
            provider_code: { type: "string", description: "The provider code if you were given one, like CA-0045TB (2 letters, dash, 4 digits, 2 letters). Otherwise leave empty." },
            provider_id: { type: "string", description: "The provider_id from your call details or from an earlier lookup, if you have one. Otherwise leave empty." }
          } }, authentication: auth } } }
      // Tania, Nov 7: Cartesia transfers are "cold", so right before transferring to Tania the caller sends her a heads-up
      // (who, which practice, why) by email, the way Rachel on Marblism announced the caller before connecting.
      ,{ key: "headsUp", body: { type: "webhook", name: "tell_tania_who", description: "Use this right BEFORE you transfer someone to Tania, every time: it tells Tania who she is about to talk to. Call it, then tell the person \"Please hold one moment while I connect you with Tania\", then transfer.", pre_tool_speech: "off", execution_mode: "immediate", response_timeout_secs: 8,
          api_schema: { url: TOOLS_URL, method: "POST", request_body_schema: { type: "object", properties: {
            action: { type: "string", constant_value: "heads_up" },
            person: { type: "string", description: "Name and role of the person you are transferring (e.g. 'Dr. Maria Lopez, the dentist' or 'Ana, office manager'). Empty if unknown." },
            reason: { type: "string", description: "In one or two sentences: why they want Tania and what you talked about (e.g. 'Asked if I was AI, wants to talk to a real person about the ADA audit')." },
            agent_name: { type: "string", description: "Your own first name." },
            business: { type: "string", dynamic_variable: "business" },
            lead_name: { type: "string", dynamic_variable: "lead_name" },
            lead_id: { type: "string", dynamic_variable: "lead_id" },
            lead_phone: { type: "string", dynamic_variable: "system__called_number" },
            call_id: { type: "string", dynamic_variable: "system__conversation_id" }
          } }, authentication: auth } } }
      ,{ key: "caller", body: { type: "webhook", name: "identify_caller", description: "Find out who is calling and why: whether Monica, George, Mariska or Alek just transferred this person to you (and about compliance or advertising), with their name and business. Use it only when the caller says they were just transferred or connected, mentions Monica, George, Mariska or Alek, or mentions a report we sent. Never use it for regular callers.", pre_tool_speech: "off", execution_mode: "immediate", response_timeout_secs: 8,
          api_schema: { url: TOOLS_URL, method: "POST", request_body_schema: { type: "object", properties: {
            action: { type: "string", constant_value: "caller" },
            caller_id: { type: "string", dynamic_variable: "system__caller_id" }
          } }, authentication: auth } } }
      ,{ key: "client", body: { type: "webhook", name: "get_office_info", description: "Silent background lookup, never something to announce. Returns the record for the office this call came in on: its name, hours, the only details you may share, and any temporary instructions. Use it on every call to a practice's own line, in your first reply, and say nothing before or while it runs. Never tell the caller you are loading, checking, looking up or getting anything.", pre_tool_speech: "off", execution_mode: "immediate", response_timeout_secs: 10,
          api_schema: { url: TOOLS_URL, method: "POST", request_body_schema: { type: "object", properties: {
            action: { type: "string", constant_value: "client" },
            called_number: { type: "string", dynamic_variable: "system__called_number" }
          } }, authentication: auth } } }
    ];
    const saved = (await store.get("tool-ids", { type: "json" })) || {};
    const tries = async (method, path, body) => { try { return await cartesia(method, path, V_READ, body); } catch (e) { if (/not found|404/i.test(e.message)) return await cartesia(method, "/v1" + path, V_READ, body); throw e; } };
    const report = { tools: {}, agents: {} };
    try {
      // Reuse tools that already exist with the same name, so running setup again never makes duplicates.
      let existing = [];
      try { const l = await tries("GET", "/agents/tools"); existing = Array.isArray(l) ? l : (l.data || l.tools || []); } catch (e) {}
      for (const d of defs) {
        // Tania, Dec 22 2026: "get_office_info" is ALSO the name of Jennifer Kennedy's SwanDesk tool, which lives in this same Cartesia
        // account and points at the SwanDesk site, not this one. Matching tools by name here would repoint it at this site's own
        // lookup, which has no SwanDesk clients, and Jennifer would stop knowing any office. Never touch it from here.
        if (d.key === "client") { report.tools[d.body.name] = "left alone (SwanDesk's own tool)"; continue; }
        if (!saved[d.key]) { const same = existing.filter((x) => x && x.name === d.body.name).sort((x, y) => String(y.updated_at || y.created_at || "").localeCompare(String(x.updated_at || x.created_at || ""))); if (same[0] && same[0].id) saved[d.key] = same[0].id; }
        if (saved[d.key]) { try { const { type, ...patch } = d.body; await tries("PATCH", "/agents/tools/" + saved[d.key], patch); report.tools[d.body.name] = "updated"; continue; } catch (e) { report.toolErrors = (report.toolErrors || []).concat(d.body.name + ": " + String(e.message || e).slice(0, 120)); delete saved[d.key]; } }
        const t = await tries("POST", "/agents/tools", d.body);
        saved[d.key] = t.id || (t.tool && t.tool.id) || ""; report.tools[d.body.name] = saved[d.key] ? "created" : "created (no id returned)";
      }
      await store.setJSON("tool-ids", saved);
    } catch (e) { return reply(502, { error: "Couldn't create the calendar tools in Cartesia: " + e.message }, origin); }
    for (const a of AGENTS.flatMap((n) => (ALLOWED_LANGS[n] || ["en"]).map((l) => agentKey(n, l))).filter((a) => a.split("_")[0] !== "jennifer").filter((a) => !Array.isArray(b.only) || b.only.includes(a))) { // b.only: update just these agents. Jennifer (SwanDesk) is never touched here: her prompt is saved with agent_prompt and her tools belong to SwanDesk.
      const id = agentId(a); if (!id) continue;
      try {
        // keypad + human/voicemail rules at the top of the agent's instructions
        let ins = "";
        try { const cur = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ); ins = withPhoneRules(((cur.config || (cur.agent && cur.agent.config)) || {}).instructions || "", a.split("_")[0]); } catch (e) {}
        await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: {
          ...(ins.length > 200 && ins.length <= 30000 ? { instructions: ins } : {}),
          ...(a.split("_")[0] !== "alek" && !a.includes("_") ? { language: a === "rachel" ? RACHEL_LANGUAGE : AGENT_LANGS(a.split("_")[0]) } : {}), // Nov 16: English + Latin Spanish for everyone
          ...(a.endsWith("_es") ? { language: { primary: "es-MX", additional: ["en"] } } : {}), // Spanish twin: native Latin Spanish voice, English ready
          tools: Object.entries(saved).filter(([k, x]) => x && TOOLSET(a.split("_")[0]).includes(k)).map(([, x]) => ({ id: x })),
          // Tania, Dec 7 2026, real call review -- agents kept narrating while they waited ("I need to pause here",
          // "waiting for somebody to pick up the phone"): skip_turn had no pre_tool_speech set at all, unlike
          // send_dtmf and voicemail_detection right beside it, so Cartesia's own default was free to generate a
          // spoken filler right before the silent wait -- a platform-level leak no amount of prompt wording
          // ("never think out loud") can fully close on its own. Explicit "off" matches its silent siblings.
          system_tools: Object.assign({ end_call: {}, send_dtmf: { pre_tool_speech: "off" }, skip_turn: { pre_tool_speech: "off", wait_timeout_secs: 30 }, voicemail_detection: { pre_tool_speech: "off" } }, rachelTransfers(a.split("_")[0]) ? { transfer_to_number: { pre_tool_speech: "force", transfers: rachelTransfers(a.split("_")[0]) } } : {})
        } });
        // Tania, Nov 6: the "are you still there?" check-in fired after 5 s of ringing/hold. Outbound callers wait much longer.
        // Tania, Nov 16: agents were still talking while the phone rang and answering recordings ("this call is recorded").
        // An initial_message made the agent speak the moment the line connected, before any human: outbound callers now have
        // NO initial message (they wait for the person to speak first). voice-watch-background hangs up any call where no
        // human greeted within 2 minutes.
        let turnNote = "";
        // Tania, Nov 23: Sebastien only ANSWERS inbound calls (same as rachel, never rachelout), so he needs
        // "greet right away" too, never the outbound wait-for-them-to-speak-first treatment below.
        // Tania, Nov 27: same rule now for "rebeccain" -- Mariska's new, separate INBOUND agent -- so she
        // greets the instant someone calls her line in. "rebecca" itself (her outbound identity) stays OUT
        // of this list on purpose: her cold calls and appointment callbacks still need to wait for a human
        // to actually speak first, so she never talks over an answering machine.
        const base0 = a.split("_")[0];
        // Tania, Dec 22 2026, Dr. Darsine's trial: Jennifer (the client receptionist) only ANSWERS calls, so she belongs on this list
        // too. Without it, every "Update agents" run wiped her Cartesia greeting (initial_message: null) and made her stay silent
        // until the caller spoke first, then say "I need to load the office information first" -- in front of the doctor.
        const inboundOnly = (base0 === "rachel") || base0 === "sebastien" || base0 === "rebeccain" || base0 === "jonathanin" || base0 === "jennifer";
        if (!inboundOnly) {
          // Tania, Nov 16 (later): with check-ins OFF the agent had no cue to keep talking when a live person went quiet
          // (after "how's it going?"), so it sat in silence and people hung up. Check-in is back at Cartesia's minimum (5 s):
          // before a human speaks the rules make the agent skip_turn silently (and skip_turn stretches the wait to 30 s
          // during hold); after a human speaks it moves on with the script.
          try { await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { initial_message: null, turn: { inactivity_check_in_secs: 5, inactivity_end_call_secs: 120 } } }); turnNote = " · silent until a human says hello · no dead air after"; }
          catch (e2) { turnNote = " · ring silence NOT set: " + String(e2.message || e2).slice(0, 80); }
        }
        report.agents[a] = (ins.length > 200 ? "connected · phone-menu & voicemail rules on" : "connected (rules not added: no script found)") + turnNote;
      } catch (e) { report.agents[a] = "error: " + e.message; }
    }
    return reply(200, report, origin);
  }

  // ---------- forget a deleted agent's ID (e.g. after deleting it in Cartesia to free a slot) ----------
  if (b.action === "agent_unlink") {
    const key = String(b.key || "").toLowerCase();
    if (!/^[a-z]+(_(es|pt))?$/.test(key) || !AGENTS.includes(key.split("_")[0])) return reply(400, { error: "Unknown agent." }, origin);
    if (process.env["CARTESIA_AGENT_" + key.toUpperCase()]) return reply(409, { error: "This agent is set in Netlify (CARTESIA_AGENT_" + key.toUpperCase() + "). Remove that variable there and redeploy." }, origin);
    const had = !!EXTRA_IDS[key]; delete EXTRA_IDS[key]; await store.setJSON("agent-ids", EXTRA_IDS);
    return reply(200, { ok: true, removed: had, key }, origin);
  }

  // ---------- copy one agent's Cartesia voice onto another (e.g. give Alek George's native-Spanish voice) ----------
  if (b.action === "agent_voice_copy") {
    const from = String(b.from || "").toLowerCase().split("_")[0], to = String(b.to || "").toLowerCase().split("_")[0];
    if (!AGENTS.includes(from) || !AGENTS.includes(to)) return reply(400, { error: "Unknown agent (from/to)." }, origin);
    const srcId = agentId(from); if (!srcId) return reply(400, { error: "No Cartesia agent for " + from + "." }, origin);
    let voiceId;
    try { const src = await cartesia("GET", "/v1/agents/" + encodeURIComponent(srcId), V_READ); const c = src.config || (src.agent && src.agent.config) || {}; voiceId = c.audio && c.audio.output && c.audio.output.voice_id; }
    catch (e) { return reply(502, { error: "Couldn't read " + from + "'s voice: " + e.message }, origin); }
    if (!voiceId) return reply(502, { error: from + " has no voice set in Cartesia." }, origin);
    const applied = [];
    for (const a of (ALLOWED_LANGS[to] || ["en"]).map((l) => agentKey(to, l))) {
      const id = agentId(a); if (!id) continue;
      try {
        const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
        const audio = JSON.parse(JSON.stringify((d.config || (d.agent && d.agent.config) || {}).audio || {}));
        audio.output = Object.assign({}, audio.output || {}, { voice_id: String(voiceId) });
        await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { audio } });
        applied.push(a + ": ok");
      } catch (e) { applied.push(a + ": " + String(e.message || e).slice(0, 80)); }
    }
    return reply(200, { copiedFrom: from, to, voiceId, applied }, origin);
  }

  // ---------- list the account's Cartesia phone numbers (for caller-ID registration) ----------
  if (b.action === "list_numbers") {
    let list = [];
    for (const path of ["/v1/phone-numbers", "/v1/phone_numbers", "/v1/telephony/phone-numbers"]) {
      try { const d = await cartesia("GET", path, V_READ); list = Array.isArray(d) ? d : (d.data || d.phone_numbers || d.phoneNumbers || d.items || []); if (list.length || Array.isArray(d)) break; } catch (e) {}
    }
    const assigned = new Set(numberIds());
    const alek = process.env.CARTESIA_ALEK_NUMBER_ID || "";
    const numbers = list.map((n) => ({ id: n.id || n.phone_number_id || n.number_id || "", number: n.phone_number || n.number || n.e164 || n.phoneNumber || "", inRotation: assigned.has(n.id || n.phone_number_id || ""), isAlekLine: (n.id || n.phone_number_id) === alek }));
    return reply(200, { count: numbers.length, numbers, rawSample: list.slice(0, 1) }, origin);
  }

  // ---------- find a Cartesia agent's real id by name (for an agent set up directly in Cartesia's own
  // console, outside Voice Studio -- e.g. Sebastien's inbound line) so it can be linked in below ----------
  if (b.action === "agent_find") {
    const q = String(b.q || "").toLowerCase();
    let list = [];
    for (const path of ["/agents", "/v1/agents"]) {
      try { const d = await cartesia("GET", path + "?limit=100", V_READ); list = Array.isArray(d) ? d : (d.data || d.agents || d.items || []); if (list.length) break; } catch (e) {}
    }
    const matches = list.filter((a) => !q || String(a.name || "").toLowerCase().includes(q)).map((a) => ({ id: a.id, name: a.name || "" }));
    return reply(200, { count: list.length, matches: matches.slice(0, 20) }, origin);
  }

  // ---------- link an already-existing Cartesia agent (made directly in Cartesia's console, e.g.
  // Sebastien) into Voice Studio, so agent_get/agent_prompt/etc. can read and manage it too ----------
  if (b.action === "agent_link") {
    const key = String(b.key || "").toLowerCase();
    const id = String(b.id || "").trim();
    if (!/^[a-z]+(_(es|pt))?$/.test(key) || !AGENTS.includes(key.split("_")[0])) return reply(400, { error: "Unknown agent." }, origin);
    if (!id) return reply(400, { error: "Missing Cartesia agent id." }, origin);
    try { await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ); } catch (e) { return reply(400, { error: "That id isn't a real Cartesia agent: " + e.message }, origin); }
    EXTRA_IDS[key] = id; await store.setJSON("agent-ids", EXTRA_IDS);
    return reply(200, { ok: true, key, id }, origin);
  }

  // ---------- Jennifer's back office: one private profile per virtual-receptionist client ----------
  if (b.action === "client_list" || b.action === "client_set" || b.action === "client_delete" || b.action === "client_preview") {
    const list = (await store.get("clients", { type: "json" })) || [];
    if (b.action === "client_set") {
      const c = b.client || {};
      const err = [];
      const plan = CLIENT_PLANS[c.plan] ? c.plan : "";
      if (!plan) err.push("plan");
      const out = { id: /^[\w-]{6,40}$/.test(String(c.id || "")) ? String(c.id) : "cl_" + crypto.randomBytes(6).toString("hex"), plan, active: c.active !== false };
      for (const [k, max] of Object.entries(CLIENT_FIELDS)) out[k] = String(c[k] == null ? "" : c[k]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
      out.type = out.type === "attorney" ? "attorney" : "doctor";
      out.jennLine = out.jennLine ? e164(out.jennLine) : "";
      if (c.jennLine && !out.jennLine) err.push("Jennifer's line (valid US number)");
      out.notifyEmail = out.notifyEmail.toLowerCase();
      if (!out.providerName) err.push("provider name");
      if (!out.practiceName) err.push("practice name");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.notifyEmail)) err.push("notification email");
      if (out.providerCode && !/^[A-Z]{2}-\d{4}[A-Z]{2}$/.test(out.providerCode.toUpperCase())) err.push("provider code like CA-0045TB");
      out.providerCode = out.providerCode.toUpperCase();
      const words = out.script ? out.script.split(/\s+/).filter(Boolean).length : 0;
      if (words > 6000) err.push("script under 6,000 words (now " + words + ")");
      if (out.jennLine && list.some((x) => x.id !== out.id && x.jennLine === out.jennLine)) err.push("a different line (that number already belongs to another client)");
      if (err.length) return reply(400, { error: "Please fix: " + err.join(", ") + "." }, origin);
      out.updatedAt = Date.now(); out.updatedBy = email;
      const i = list.findIndex((x) => x.id === out.id);
      if (i >= 0) { out.createdAt = list[i].createdAt || Date.now(); list[i] = out; } else { out.createdAt = Date.now(); list.push(out); }
      await store.setJSON("clients", list);
      return reply(200, { ok: true, client: out, clients: list }, origin);
    }
    if (b.action === "client_delete") {
      const next = list.filter((x) => x.id !== String(b.id || ""));
      if (next.length === list.length) return reply(404, { error: "Client not found." }, origin);
      await store.setJSON("clients", next);
      return reply(200, { ok: true, clients: next }, origin);
    }
    if (b.action === "client_preview") {
      const c = list.find((x) => x.id === String(b.id || ""));
      if (!c) return reply(404, { error: "Save the client first." }, origin);
      const toolSecret = await store.get("tool-secret");
      if (!toolSecret) return reply(400, { error: "Jennifer's tools aren't set up yet." }, origin);
      if (!c.jennLine) return reply(400, { error: "Add Jennifer's line for this client to preview what she hears on a call to it." }, origin);
      const r = await fetch(TOOLS_URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + toolSecret }, body: JSON.stringify({ action: "client", called_number: c.jennLine }) });
      return reply(200, { text: await r.text() }, origin);
    }
    const usage = (await store.get("jk-usage", { type: "json" })) || {}, mo = new Date().toISOString().slice(0, 7);
    const callLog = ((await store.get("jk-log", { type: "json" })) || []).slice(0, 100);
    return reply(200, { clients: list.map((c) => Object.assign({}, c, { minutesThisMonth: usage[c.id + ":" + mo] || 0 })), plans: CLIENT_PLANS, callLog }, origin);
  }

  // ---------- Jennifer Moreau (WSMN Central) email-only requests from Rachel ----------
  if (b.action === "central_list") {
    const list = (await store.get("central", { type: "json" })) || [];
    return reply(200, { requests: list.slice(0, 200).map(({ ip, ...r }) => r) }, origin);
  }

  // ---------- change one agent's voice (keeps every other audio setting) ----------
  // CSO, Dec 6 2026: "Preserve the original voice ID for rollback" -- before overwriting voice_id, record
  // whatever was live as a rolling history entry (voice-history.mjs, same pattern as prompt rollback). This
  // never blocks the voice change itself: a history-store failure still lets the real Cartesia write through.
  if (b.action === "agent_voice") {
    const name = String(b.agent || "").toLowerCase(), id = AGENTS.includes(name) ? agentId(agentKey(name, LANGS[b.lang] ? b.lang : "en")) : "";
    if (!id) return reply(400, { error: "No Cartesia agent is linked for " + (b.agent || "that agent") + "." }, origin);
    if (!/^[\w-]{8,80}$/.test(String(b.voiceId || ""))) return reply(400, { error: "Pick a voice first." }, origin);
    try {
      const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
      const audio = JSON.parse(JSON.stringify((d.config || (d.agent && d.agent.config) || {}).audio || {}));
      const previousVoiceId = (audio.output && audio.output.voice_id) || "";
      const history = await recordVoiceVersion(name, previousVoiceId, { lang: b.lang || "en" });
      audio.output = Object.assign({}, audio.output || {}, { voice_id: String(b.voiceId) });
      await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { audio } });
      return reply(200, { ok: true, agent: name, voiceId: String(b.voiceId), previousVoiceId, historyRecorded: history.recorded }, origin);
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- read-only: show every recorded voice change for one agent, oldest first (Dec 7 2026 -- added so
  // Tania can see whether "undo" (the most recent change) is enough, or whether she needs to go all the way
  // back to the very first/original voice recorded, before picking either rollback). Never writes anything.
  if (b.action === "agent_voice_history") {
    const name = String(b.agent || "").toLowerCase();
    const hist = await getVoiceVersionHistory(name);
    const original = await getOriginalVoiceVersion(name);
    const previous = await getPreviousVoiceVersion(name);
    return reply(200, { agent: name, history: hist, original, previous }, origin);
  }

  // ---------- undo the most recent voice change for one agent ----------
  if (b.action === "agent_voice_rollback") {
    const name = String(b.agent || "").toLowerCase(), id = AGENTS.includes(name) ? agentId(agentKey(name, LANGS[b.lang] ? b.lang : "en")) : "";
    if (!id) return reply(400, { error: "No Cartesia agent is linked for " + (b.agent || "that agent") + "." }, origin);
    const prev = await getPreviousVoiceVersion(name);
    if (!prev || !prev.voiceId) return reply(400, { error: "No earlier voice on record for " + name + " to roll back to." }, origin);
    try {
      const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
      const audio = JSON.parse(JSON.stringify((d.config || (d.agent && d.agent.config) || {}).audio || {}));
      const currentVoiceId = (audio.output && audio.output.voice_id) || "";
      // record the voice we're rolling back AWAY from too, so the rollback itself can be undone
      await recordVoiceVersion(name, currentVoiceId, { lang: b.lang || "en", rollback: true });
      audio.output = Object.assign({}, audio.output || {}, { voice_id: String(prev.voiceId) });
      await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { audio } });
      return reply(200, { ok: true, agent: name, voiceId: String(prev.voiceId), rolledBackFrom: currentVoiceId, recordedAt: prev.at }, origin);
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- launch readiness: test everything that can be tested without placing a call ----------
  if (b.action === "preflight") {
    const checks = [];
    const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail: String(detail || "") });
    add("Cartesia key", hasKey, hasKey ? "set" : "missing");
    add("Caller-ID numbers", nums.length > 0, nums.length + " in CARTESIA_FROM_NUMBER_IDS (need 4 for outbound)");
    add("Live calling switch", liveOn(), liveOn() ? "on" : "off (set VOICE_CALLING_ENABLED=on on launch day)");
    const savedTools = (await store.get("tool-ids", { type: "json" })) || {};
    const voices = {};
    for (const a of AGENTS) {
      const id = agentId(a);
      if (!id) { add("Agent: " + a, false, "not linked"); continue; }
      try {
        const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
        const c = d.config || (d.agent && d.agent.config) || {};
        const have = new Set((c.tools || []).map((t) => t.id || t));
        const want = TOOLSET(a);
        const missing = want.filter((k) => !savedTools[k] || !have.has(savedTools[k]));
        const v = (c.audio && c.audio.output && c.audio.output.voice_id) || "";
        voices[a] = v;
        add("Agent: " + a, !missing.length && (c.instructions || "").length > 200, (d.name || id) + (missing.length ? " · missing tools: " + missing.join(", ") : " · tools OK") + " · voice " + (v ? v.slice(0, 8) : "none"));
      } catch (e) { add("Agent: " + a, false, e.message); }
    }
    const dup = Object.entries(voices).filter(([a, v]) => v && Object.entries(voices).some(([b2, w]) => b2 !== a && w === v)).map(([a]) => a);
    add("Each agent has her/his own voice", !dup.length, dup.length ? "shared by: " + dup.join(", ") : "all different");
    const toolSecret = await store.get("tool-secret");
    async function tool(body) {
      const r = await fetch(TOOLS_URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + toolSecret }, body: JSON.stringify(body) });
      return { ok: r.ok, text: (await r.text()).slice(0, 300) };
    }
    if (!toolSecret) add("Jennifer directory lookup", false, "tools not set up (run agent setup)");
    else {
      const code = clean(b.testCode, 12), nm = clean(b.testName, 80) || "Colbert";
      try { const t = await tool({ action: "provider", provider_name: nm }); add("Jennifer lookup by name (" + nm + ")", t.ok && /Name:/.test(t.text), t.text.split("\n")[0]); } catch (e) { add("Jennifer lookup by name", false, e.message); }
      if (code) { try { const t = await tool({ action: "provider", provider_code: code }); add("Jennifer lookup by code (" + code + ")", t.ok && /Name:/.test(t.text), t.text.split("\n")[0]); } catch (e) { add("Jennifer lookup by code", false, e.message); } }
      try { const r = await fetch(TOOLS_URL + "?action=slots&state=CA", { headers: { Authorization: "Bearer " + toolSecret } }); const t = await r.text(); add("Booking tool: Tania's open times", r.ok && /slot_id/.test(t), t.split("\n").slice(0, 2).join(" ").slice(0, 160)); } catch (e) { add("Booking tool", false, e.message); }
    }
    const q = (await store.get("queue", { type: "json" })) || {};
    add("Auto-dial queue", true, (q.paused ? "paused" : "running") + " · " + ((q.leads || []).filter((l) => l.status === "queued").length) + " queued");
    return reply(200, { ready: checks.every((c) => c.ok), checks }, origin);
  }

  // ---------- move specific queued leads (by lead id) to another caller, e.g. no-website practices -> Alek for The WebSwan ----------
  if (b.action === "queue_move") {
    const to = String(b.to || "").toLowerCase(), ids = new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => String(x)));
    if (!AGENTS.includes(to) || !ids.size) return reply(400, { error: "Pick the caller and the leads to move." }, origin);
    const task = String(b.task || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim().slice(0, 1500);
    if (BRIEFED(to) && b.mode === "floating" && task.length < 10) return reply(400, { error: "Give " + BRIEFED_NAME(to) + " the script." }, origin);
    const q = (await store.get("queue", { type: "json" })) || { leads: [] };
    let moved = 0;
    for (const l of q.leads || []) {
      if (l.status !== "queued" || !ids.has(String(l.id))) continue;
      l.agent = to; if (b.mode === "floating") { l.mode = "floating"; l.task = task; } if (b.campaign) l.campaign = String(b.campaign).slice(0, 120);
      if (b.lang && LANGS[b.lang]) l.lang = b.lang; moved++;
    }
    await store.setJSON("queue", q);
    return reply(200, { moved, supported: true }, origin);
  }

  // ---------- move queued leads from one caller to another (e.g. George's attorneys -> Alek for SwanDesk AI) ----------
  if (b.action === "queue_reassign") {
    const from = String(b.from || "").toLowerCase(), to = String(b.to || "").toLowerCase();
    if (!AGENTS.includes(from) || !AGENTS.includes(to)) return reply(400, { error: "Pick two callers." }, origin);
    const q = (await store.get("queue", { type: "json" })) || { leads: [] };
    const task = String(b.task || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim().slice(0, 1500);
    if (BRIEFED(to) && b.mode === "floating" && task.length < 10) return reply(400, { error: "Give " + BRIEFED_NAME(to) + " the script." }, origin);
    let moved = 0;
    for (const l of q.leads || []) {
      if (l.status !== "queued" || String(l.agent || "").toLowerCase() !== from) continue;
      l.agent = to; if (b.mode === "floating") { l.mode = "floating"; l.task = task; } if (b.campaign) l.campaign = String(b.campaign).slice(0, 120); moved++;
    }
    await store.setJSON("queue", q);
    return reply(200, { moved }, origin);
  }

  // ---------- SDR AI brain (Voice Studio): call reviews and script coaching, answered as JSON ----------
  // Runs here with the server's AI keys (Gemini first) instead of Firebase AI Logic in the browser.
  if (b.action === "sdr_brain") {
    const system = String(b.system || "").slice(0, 6000), task = String(b.task || "").slice(0, 8000);
    const data = JSON.stringify(b.data == null ? {} : b.data).slice(0, 30000);
    if (!task) return reply(400, { error: "Nothing to ask." }, origin);
    let lastErr = "";
    const parse = (t) => { const txt = String(t || "").replace(/^\s*```(json)?/i, "").replace(/```\s*$/, "").trim(); const i = txt.indexOf("{"), j = txt.lastIndexOf("}"); return JSON.parse(i >= 0 ? txt.slice(i, j + 1) : txt); };
    // Fast path (must finish inside Netlify's ~10 s limit): Gemini Flash-Lite, no thinking, JSON mode.
    if (process.env.GEMINI_API_KEY) {
      for (const model of ["gemini-flash-lite-latest", "gemini-2.5-flash-lite", "gemini-flash-latest"]) {
        try {
          const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 8000);
          const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + encodeURIComponent(process.env.GEMINI_API_KEY), { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: task + "\n\nDATA:\n" + data }] }],
              generationConfig: { responseMimeType: "application/json", temperature: 0.4, maxOutputTokens: 2000, thinkingConfig: { thinkingBudget: 0 } } }) });
          clearTimeout(tm);
          const j = await r.json().catch(() => ({}));
          if (!r.ok) { lastErr = "Gemini " + model + ": " + ((j.error && j.error.message) || r.status); continue; }
          const t = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((x) => x.text || "").join("");
          return reply(200, { result: parse(t), provider: "gemini" }, origin);
        } catch (e) { lastErr = String(e.name === "AbortError" ? "Gemini took too long" : e.message || e).slice(0, 200); }
      }
    }
    try { const r = await askAI("deepseek", system + "\nAlways answer with valid JSON only, no markdown.", [{ role: "user", content: task + "\n\nDATA:\n" + data }], 1500); return reply(200, { result: parse(r.text), provider: r.provider }, origin); }
    catch (e) { lastErr = String(e.message || e).slice(0, 200); }
    return reply(502, { error: "The SDR brain couldn't answer: " + lastErr }, origin);
  }

  // ---------- push finished AI calls into WorkPilot's blue list right now ----------
  if (b.action === "wp_sync") {
    try { return reply(200, await runWorkpilotSync(Math.min(24 * 14, Math.max(1, Number(b.hours) || 72))), origin); }
    catch (e) { return reply(502, { error: String(e.message || e).slice(0, 300) }, origin); }
  }
  if (b.action === "wp_sync_status") return reply(200, (await store.get("wp-sync-status", { type: "json" }).catch(() => null)) || { never: true }, origin);
  // CSO directive, Dec 6 2026, item #3 ("make the failure visible in Voice Studio"): read-only view of the
  // same per-agent prompt-sync health record the automated sync writes every run (prompt-safeguards.mjs). Any
  // agent currently REFUSED or unverified is a real, live defect: its script fixes are not reaching the phone.
  // CSO final deployment memo, Dec 6 2026, item #1: "Implement a compact Brain Synchronization Status panel
  // inside the existing Brain Room." These are the exact six managed agents she asked to be able to see --
  // "operational identity" is their real current calling name, distinct from the internal code key (rebecca's
  // identity is Mariska Verna now; rachel's two rows are the same person in two different jobs). Kept as one
  // fixed list so the panel never silently grows or shrinks just because a new sync-status record appears.
  const BRAIN_PANEL_AGENTS = [
    ["jenna", "Jenna Lightborn", "Compliance outreach: healthcare and nonprofit tracks (English)"],
    ["george", "George Dominguez", "WSMN attorney outreach: SwanDesk AI, Sentinel DIY, video (English/Spanish)"],
    ["rebecca", "Rebecca", "On-demand outbound sales and appointment setter for Jonathan and Tania (English/Spanish/Portuguese)"],
    ["rachel", "Rachel Bennett", "Inbound receptionist"],
    ["rachelout", "Rachel Bennett", "Outbound callback appointment setting"],
    ["jonathan", "Jonathan Peters", "Compliance Intelligence Director"],
    ["jonathanin", "Jonathan McIntosh (Inbound)", "Inbound line (Tania consults + public callers)"],
  ];
  if (b.action === "prompt_sync_status") {
    try {
      const all = await readPromptCheckStatus();
      // Back-compat with the existing cross-page banner, now using the real four-state classification instead
      // of only ever catching "refused" -- FAILED/DRIFTED/UNVERIFIED used to pass through this filter silently.
      const problems = Object.entries(all).filter(([, v]) => v && (isProblemState(v.state) || v.ok === false)).map(([k]) => k);
      const approvals = await getProductionApprovals();
      // "The interface must consume actual backend data. Never display an assumed healthy status when data
      // cannot be retrieved" -- an agent with no recorded check yet gets hasData: false and no state/size
      // fields at all, rather than a fabricated "healthy" row. historyCount beats sending the full history
      // array on every poll; the detail call below fetches it only when a person actually expands a row.
      const panel = await Promise.all(BRAIN_PANEL_AGENTS.map(async ([key, name, identity]) => {
        const entry = all[key] || null;
        const lastVerified = await getLastVerifiedVersion(key).catch(() => null);
        const history = await readPromptErrorHistory(key).catch(() => []);
        const approval = approvals[key] || null;
        return {
          key, name, identity,
          target: PERMANENT_CHAR_TARGET, hardCap: PERMANENT_CHAR_HARD_CAP,
          hasData: !!entry,
          promptSize: entry ? (entry.length || entry.promptSize || 0) : null,
          state: entry ? entry.state || null : null,
          lastCheckedAt: entry ? entry.at || null : null,
          lastSyncedAt: entry && (entry.state === "verified" || entry.state === "drift-detected" || entry.state === "unverified") ? entry.at : null,
          lastVerifiedAt: lastVerified ? lastVerified.at : null,
          lastVerifiedFingerprint: lastVerified ? lastVerified.fingerprint : null,
          errorCondition: entry && isProblemState(entry.state) ? entry.state : null,
          errorReason: entry && isProblemState(entry.state) ? entry.reason || null : null,
          providerResponse: entry && isProblemState(entry.state) ? entry.providerResponse || null : null,
          correctiveAction: entry && isProblemState(entry.state) ? (entry.correctiveAction || correctiveAction(entry.state)) : null,
          historyCount: Array.isArray(history) ? history.length : 0,
          productionApproved: !!(approval && approval.approved),
          productionApprovedAt: approval && approval.approved ? approval.at : null,
          productionApprovedBy: approval && approval.approved ? approval.by : null,
        };
      }));
      return reply(200, { agents: all, problems, panel }, origin);
    } catch (e) { return reply(502, { error: String(e.message || e).slice(0, 300) }, origin); }
  }
  // Read-only detail call for one agent's expandable error-history section -- kept separate from the panel
  // poll above so routine refreshes stay small; a person only pays for this when they actually open a row.
  if (b.action === "prompt_sync_history") {
    const key = String(b.agent || "").toLowerCase();
    if (!BRAIN_PANEL_AGENTS.some(([k]) => k === key)) return reply(400, { error: "Unknown agent." }, origin);
    try { return reply(200, { agent: key, history: await readPromptErrorHistory(key) }, origin); }
    catch (e) { return reply(502, { error: String(e.message || e).slice(0, 300) }, origin); }
  }
  // "Production approval must remain independent of technical synchronization health" -- a deliberate CEO
  // action, never inferred from a sync result. Who approved it is whatever Google account is already signed
  // in to this session (verifyOwner, checked once at the top of this function) -- never trust a client-supplied name.
  if (b.action === "prompt_production_approve" || b.action === "prompt_production_unapprove") {
    const key = String(b.agent || "").toLowerCase();
    if (!BRAIN_PANEL_AGENTS.some(([k]) => k === key)) return reply(400, { error: "Unknown agent." }, origin);
    const approved = b.action === "prompt_production_approve";
    try {
      const r = await setProductionApproval(key, approved, email, b.note);
      if (!r.ok) return reply(502, { error: r.error }, origin);
      return reply(200, { ok: true, agent: key, approval: r.entry }, origin);
    } catch (e) { return reply(502, { error: String(e.message || e).slice(0, 300) }, origin); }
  }

  // ---------- update one agent's instructions (system prompt) in Cartesia ----------
  if (b.action === "agent_prompt") {
    const name = String(b.agent || "").toLowerCase(), id = AGENTS.includes(name) ? agentId(agentKey(name, LANGS[b.lang] ? b.lang : "en")) : "";
    if (!id) return reply(400, { error: "No Cartesia agent is linked for " + (b.agent || "that agent") + "." }, origin);
    let ins = withPhoneRules(String(b.instructions || "").trim(), name);
    if (ins.length < 50) return reply(400, { error: "The prompt looks empty." }, origin);
    // Tania, Nov 12: a full write must never drop the coaching notes. Their source of truth is the AI Office store
    // (brain-notes); the prompt only holds a copy. So every write re-attaches that copy before it lands. Markers match notes_resync.
    let notesKept = 0;
    {
      const NS = "=== TANIA'S COACHING NOTES = CORRECTIONS (your brain). Each note corrects HOW you do something in your script. It does not change your script, your opening or your personality, and it is never extra words or sentences to add. Never duplicate a word, a sentence or a question: if a note covers something your script also says, say it once, the corrected way. ===";
      const NE = "=== END OF TANIA'S COACHING NOTES ===";
      const a = ins.indexOf(NS), z = ins.indexOf(NE);
      const base = (a >= 0 && z > a ? ins.slice(0, a) + ins.slice(z + NE.length) : ins).trim();
      let notes = [];
      // Tania, Dec 4 2026: same filter as the automated sync (syncPhone/phoneNotes in lib/team.mjs) -- a note
      // tagged category:"knowledge" (paid-source sales intelligence, vendor research, methodology) is for the AI
      // Office chat persona only and never gets written into a phone agent's live Cartesia call script, even on
      // a manual Voice Studio save.
      try { const all = (await teamStore().get("brain-notes", { type: "json" })) || {}; notes = name === "sebastien" ? [] : phoneNotes(all[name] || []); } catch (e) {} // Dec 26 2026: Sebastien's brain-notes belong to his AI Office lead-profiler persona, never his inbound phone line (Tania: "remove them")
      if (notes.length) { ins = base + "\n\n" + NS + "\n" + notes.map((n) => "- " + n.note).join("\n") + "\n" + NE; notesKept = notes.length; }
      else ins = base;
    }
    // Dec 22 2026: a full write must not drop Tania's temporary instructions either; strip any stale copy typed into the editor, then re-attach the live list.
    {
      let tempList = []; try { const all = (await teamStore().get("temp-instructions", { type: "json" })) || {}; tempList = TEMP_PROMPT_AGENTS.includes(name) ? activeTemp(all[name]) : []; } catch (e) {}
      ins = withTemp(ins, tempBlock(tempList));
    }
    // Tania, Dec 4 2026: "a manually edited prompt should not silently become an alternative source of truth."
    // For an agent with an automated baseline (CALL_BLOCKS -- monica/george/rebecca/jenna), a manual full-prompt
    // save here is never invisible: stamp it with who/when, so anyone looking at the live Cartesia prompt (or
    // this file's next read) can see it was hand-edited and exactly when, instead of silently assuming it's
    // whatever call-scripts.mjs currently says. This never blocks the save -- the manual editor stays available
    // -- it just makes the override visible instead of silent.
    if (CALL_BLOCKS[name]) {
      const MS = "=== MANUALLY SAVED IN VOICE STUDIO (not from call-scripts.mjs -- a hand edit overrides the automated baseline until someone saves over it again) ===";
      const ME = "=== END MANUAL-SAVE NOTE ===";
      const ai = ins.indexOf(MS), zi = ins.indexOf(ME);
      if (ai >= 0 && zi > ai) ins = (ins.slice(0, ai) + ins.slice(zi + ME.length)).trim();
      ins = ins + "\n\n" + MS + "\nLast hand-saved " + new Date().toISOString() + " via Voice Studio's manual prompt editor.\n" + ME;
    }
    if (ins.length > 30000) return reply(400, { error: "The prompt" + (notesKept ? " plus " + name + "'s " + notesKept + " coaching notes" : "") + " would be " + ins.length + " characters, over the 30,000 limit. Trim it by " + (ins.length - 30000) + "." }, origin);
    // Tania, Nov 15: a campaign script (the SCRIPT box only — never personality, rebuttals or the rest of the prompt)
    // can self-expire 24h-1 week after it's saved. Only a Save-script call sends scriptExpireHours; prompt/rebuttal
    // saves leave whatever expiry is already queued alone. A scheduled sweep (sweepExpiredScripts, below) clears it.
    let scriptExpiry = null;
    if (Object.prototype.hasOwnProperty.call(b, "scriptExpireHours")) {
      const st = teamStore();
      const exp = (await st.get("script-expiry", { type: "json" })) || {};
      const hrs = Number(b.scriptExpireHours);
      if (hrs > 0) { const clamped = Math.min(168, Math.max(24, hrs)); exp[name] = { expiresAt: Date.now() + clamped * 3600000, hours: clamped }; scriptExpiry = exp[name]; }
      else delete exp[name];
      await st.setJSON("script-expiry", exp);
    }
    try {
      await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { instructions: ins } });
      return reply(200, { ok: true, agent: name, chars: ins.length, notesKept, scriptExpiry }, origin);
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- one-time full prompt rebuild from CALL_BLOCKS source, discarding whatever's currently live ----------
  // CEO/CSO final deployment memo, Dec 6 2026: "Complete the one-time rebuild of both Rachel identities." Her
  // live prompt long predates the HOW/SCRIPT/REBUTTALS marker architecture, so the ordinary scheduled sync
  // (restructure(), in rachel-after-call.mjs -- which can only find-and-replace content inside markers it
  // RECOGNIZES as already present) can only ever append CALL_BLOCKS content next to whatever unmarked prose
  // is already live, never cleanly replace it -- confirmed earlier this session by a dry run that grew her
  // assembled prompt past the 30,000 hard cap (a safe failure: validateAssembledPrompt refuses it rather than
  // writing anything, but it never performs the actual rebuild either). This is the real one-time fix: build
  // fresh from CALL_BLOCKS alone via the same withPhoneRules() the manual Voice Studio save already trusts,
  // discarding whatever currently lives there for the managed sections, then write and verify it exactly like
  // the scheduled sync does (same VERIFIED/DRIFTED/UNVERIFIED read-back logic, same recorded history). Meant
  // to be triggered once per agent, deliberately, from a clearly-labeled Brain Room button -- never scheduled.
  if (b.action === "agent_rebuild_from_source") {
    const key = String(b.agent || "").toLowerCase();
    if (!BRAIN_PANEL_AGENTS.some(([k]) => k === key)) return reply(400, { error: "Unknown agent. This rebuild tool is scoped to the six managed operational brains only." }, origin);
    const code = CALL_BLOCKS[key];
    if (!code) return reply(400, { error: "No managed source blocks exist for " + key + " yet in call-scripts.mjs." }, origin);
    const id = agentId(key);
    if (!id) return reply(400, { error: "No Cartesia agent is linked for " + key + " (CARTESIA_AGENT_" + key.toUpperCase() + ")." }, origin);
    const next = withPhoneRules(code.join("\n\n"), key);
    const check = validateAssembledPrompt(next, { agentKey: key });
    if (!check.ok) {
      const entry = await recordPromptCheck(key, { ...check, state: SYNC_STATE.REFUSED, providerResponse: "not attempted -- refused locally before any write (manual one-time rebuild)" });
      await notifySyncProblemChange(key, entry);
      return reply(400, { error: "Refused: " + check.reason }, origin);
    }
    try {
      await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { instructions: next } });
    } catch (e) {
      const entry = await recordPromptCheck(key, { ...check, ok: false, state: SYNC_STATE.FAILED, reason: "Cartesia rejected the one-time rebuild write: " + e.message, providerResponse: "PATCH error: " + e.message });
      await notifySyncProblemChange(key, entry);
      return reply(502, { error: "Cartesia: " + e.message }, origin);
    }
    let verified = false, readBackCompleted = false, providerResponse = "PATCH ok";
    try {
      const vd = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
      const live = String(((vd.config || (vd.agent && vd.agent.config)) || {}).instructions || "");
      verified = live === next; readBackCompleted = true;
      providerResponse = "PATCH ok, verify GET ok";
    } catch (e) { providerResponse = "PATCH ok, verify GET threw: " + e.message; }
    await recordPromptVersion(key, next, { verified, agent: key });
    const state = verified ? SYNC_STATE.VERIFIED : (readBackCompleted ? SYNC_STATE.DRIFTED : SYNC_STATE.UNVERIFIED);
    const reason = verified ? "One-time rebuild from source, verified live" : readBackCompleted ? "Rebuild write accepted but the live read-back does not match -- treat as unsynced" : "Rebuild write accepted but could not be verified by reading it back";
    const entry = await recordPromptCheck(key, { ...check, ok: verified, state, reason, providerResponse });
    await notifySyncProblemChange(key, entry);
    return reply(200, { ok: verified, agent: key, chars: next.length, state, reason }, origin);
  }

  // ---------- Rachel's scheduled follow-up -> Rebecca calls it NOW (Tania, Dec 7 2026) ----------
  // Rachel's follow-ups no longer dial themselves (rachel-followups.mjs only reports now). Tania taps "Call now with
  // Rebecca" on one item: this builds Rebecca's per-call brief from that follow-up's script and falls straight into the
  // "start" action below, so every start gate (silence/Sunday, DNC, already-called-today, duplicate-contact, budget,
  // number caps) runs exactly as for any manual call. Owner-only like every action here (viaOffice is refused above).
  let followupCall = null;
  if (b.action === "followup_call_rebecca") {
    const fid = clean(b.id, 60);
    const fl = (await store.get("rachel-followups", { type: "json" })) || [];
    const f = fl.find((x) => x.id === fid);
    if (!f) return reply(404, { error: "That follow-up wasn't found." }, origin);
    if (f.status !== "scheduled") return reply(409, { error: "That follow-up is already " + f.status + "." }, origin);
    if (f.approved === false) return reply(409, { error: "This follow-up is on hold. Approve its script on the follow-up card first, then call." }, origin);
    const fphone = e164(f.phone);
    if (!fphone) return reply(400, { error: "This follow-up has no valid US phone number." }, origin);
    const d10 = (x) => String(x || "").replace(/\D/g, "").slice(-10);
    const bk = ((await store.get("bookings", { type: "json" })) || []).find((x) => (x.email && f.email && x.email.toLowerCase() === f.email.toLowerCase()) || (x.phone && d10(x.phone) === d10(f.phone)));
    if (bk) return reply(409, { error: "They already booked an appointment -- no call needed." }, origin);
    const ftz = STATE_TZ[f.state] || "America/New_York";
    const fh = Number(new Intl.DateTimeFormat("en-US", { timeZone: ftz, hour: "numeric", hourCycle: "h23" }).format(new Date())), fwd = new Intl.DateTimeFormat("en-US", { timeZone: ftz, weekday: "short" }).format(new Date());
    if (!b.force && (fh < 8 || fh >= 17 || fwd === "Sat" || fwd === "Sun")) return reply(409, { error: "It's outside their business hours (8 AM-5 PM weekdays, their time) -- try again then." }, origin);
    const fkind = f.kind === "advertising" ? "advertising" : "compliance";
    const fOD = f.source === "on-demand";
    const fbrief = [fOD ? "ON-DEMAND CAMPAIGN CALL -- Tania pushed this practice to you (Rebecca) from her WorkPilot list. This is a COLD call: nobody has emailed or spoken to them before, so never say you are following up, never say Jenna called, never say a report was sent. The script below was written for THIS prospect. FOLLOW IT word for word, line by line, in order -- including the rebuttals when they push back and the office administrator / practice manager question when the doctor is not available. Say YOUR name (Rebecca), never Rachel. Never invent a name or a date: only the ones written in the script. Read ONLY this one script on this call -- never mix in Jonathan's or Jenna's script, and never read another agent's script out to the prospect." : "RACHEL FOLLOW-UP CALL -- Tania asked you (Rebecca) to make it. The script below was prepared by Sebastien (his profiling, website inspection and intelligence) for the call to set the appointment with Jonathan. FOLLOW IT WORD FOR WORD, line by line, in order -- including the rebuttals when they push back and the office administrator / practice manager question when the doctor is not available. Say YOUR name (Rebecca), never Rachel. Never invent a name or a date: only the ones written in the script. Read ONLY this one script on this call -- never mix in Jonathan's or Jenna's script, and never read another agent's script out to the prospect.",
      "CALL RULES (Tania, Dec 9 2026): (1) SILENCE: if you asked a question and nobody answers, wait 2 seconds, then repeat that same question or ask again for the best email. Never invent a new question or an off-script line, and never ask about new patients or anything not in your script. (2) PHONE MENUS: if a recording or phone menu answers, you may press 1 once to reach the front desk; if no live person is on the line within about 1 minute of the call connecting (still in a menu, a recording or on hold), hang up and do not leave a voicemail. A voicemail greeting: hang up at once, no message.",
      fOD ? "Cold call to " + (f.business || "this practice") + ". Book the 10-minute call yourself with Tania's calendar (" + (fkind === "advertising" ? "with Tania -- put 'advertising' in the booking notes" : "with Jonathan -- keep the booking notes free of advertising words") + ")." : "Tania emailed this " + (f.business ? f.business + " " : "") + (fkind === "advertising" ? "an advertising (WebSwan Media Network) offer" : "a website compliance report") + (f.email ? " at " + f.email : "") + ". Confirm they got it, then book the 10-minute call yourself with Tania's calendar (" + (fkind === "advertising" ? "with Tania -- put 'advertising' in the booking notes" : "with Jonathan -- keep the booking notes free of advertising words") + ").",
      f.note && "Notes: " + f.note, f.website && "Website: " + f.website,
      fOD && fkind === "compliance" && "STANDING REBUTTAL -- use it whenever they push back:\n" + PUSHBACK_REBUTTAL_SHORT,
      !fOD && fkind === "compliance" && "MANDATORY: use this COMPLIANCE FOLLOW-UP SCRIPT word for word, and every rebuttal in the script below (including the standing \"did the doctor ask for it?\" rebuttal) whenever they push back.\n" + REBECCA_COMPLIANCE_SCRIPT,
      (fOD ? "REBECCA'S SCRIPT FOR THIS PROSPECT (fill the [blanks] only from the lead's own facts; never read Jonathan's or Jenna's script to the prospect): " : "REBECCA'S SCRIPT -- SEBASTIEN'S CALL FACTS (names, week, findings -- fill the [blanks] only from these; never read Jonathan's or Jenna's script to the prospect): ") + (String(f.script || "").trim() || fallbackRachelScript(f))].filter(Boolean).join("\n");
    followupCall = f;
    b = { action: "start", agent: "rebecca", phone: fphone, lang: "en", mode: "floating", task: fbrief, leadId: f.wpLeadId || f.id, leadName: f.name || "", business: f.business || "", state: f.state || "", website: f.website || "", findings: f.note || "", leadEmail: f.email || "", campaign: (fOD ? "Rebecca on-demand (" : "Rachel follow-up (") + fkind + ")", force: !!b.force && b.force === true };
  }

  // ---------- start one live call ----------
  // Dec 7 2026: "computer practice" -- the agent's REAL prompt run through a text model: zero Cartesia minutes, no call placed, nothing dialed.
  if (b.action === "practice_sim") {
    const agent = String(b.agent || "").toLowerCase();
    const sim = await import("../lib/practice-sim.mjs");
    if (!sim.SIM_AGENTS.includes(agent)) return reply(400, { error: "Practice supports " + sim.SIM_AGENTS.join(", ") + "." }, origin);
    let live = []; try { live = (await import("./rachel-after-call.mjs")).liveBlocksFor(agent); } catch (e) { live = []; }
    let system; try { system = sim.buildSimPrompt(agent, b, live) + sim.SIM_FRAME; } catch (e) { return reply(400, { error: String(e.message || e) }, origin); }
    const msgs = sim.simMessages(b.history);
    if (!msgs.length || msgs[msgs.length - 1].role !== "user") return reply(400, { error: "Type what the other person says first." }, origin);
    try {
      const ai = await askAI("claude", system, msgs, 400); // askAI returns { text, provider }, never a bare string
      const out = String((ai && typeof ai === "object" ? ai.text : ai) || "").trim();
      return reply(200, { reply: out, silent: /^\[SILENT\]$/i.test(out), promptChars: system.length }, origin);
    } catch (e) { return reply(502, { error: "Practice model unavailable: " + String(e.message || e).slice(0, 160) }, origin); }
  }
  if (b.action === "start") {
    if (!liveOn()) return reply(403, { error: "Live calling is switched off (VOICE_CALLING_ENABLED is not on)." }, origin);
    const name = String(b.agent || "").toLowerCase();
    const lang = LANGS[b.lang] ? b.lang : "en";
    if (AGENTS.includes(name) && !(ALLOWED_LANGS[name] || ["en"]).includes(lang)) return reply(400, { error: `${name} doesn't call in ${LANGS[lang]}.` }, origin);
    const aid = AGENTS.includes(name) ? callAgentId(name, lang) : "";
    const offerTaskFor = name === "jenna" ? jennaOfferTask : name === "george" ? georgeOfferTask : null;
    // Tania, Dec 27 2026: "Donor Trust & Compliance Audit" -- a one-off practice/on-demand campaign for Jenna,
    // George and Rebecca only (never the scheduled dialer: donorTrustTask lives outside JENNA_OFFERS and
    // planTaskFor entirely, see dialer-plan.mjs). Checked before the normal offerTaskFor dispatch below so it
    // works the same way as any other campaign pick on these three agents' pages.
    const donorTrustFor = b.offer === "donor_trust" && ["jenna", "george", "rebecca"].includes(name)
      ? donorTrustTask(name === "jenna" ? "Jenna" : name === "george" ? "George" : "Rebecca", clean(b.findings, 900))
      : "";
    const mode = b.mode === "floating" || name === "jenna" ? "floating" : "selling", task = donorTrustFor ? donorTrustFor.replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim() : (offerTaskFor && offerTaskFor(b.offer, { kind: b.kind }, clean(b.findings, 900))) ? offerTaskFor(b.offer, { kind: b.kind }, clean(b.findings, 900)).replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim() : (b.practice === true && b.realScript === true && name === "jenna")
      // Tania, Dec 7 2026: a Jenna practice call must run the EXACT per-call script a live call gets (same planTaskFor the dialer uses), never a generic placeholder brief.
      ? planTaskFor("jenna", { name: clean(b.leadName, 120), business: clean(b.business, 160), state: clean(b.state, 2).toUpperCase(), vertical: b.kind === "attorney" ? "attorney" : "doctor", tags: [b.kind === "attorney" ? "attorney" : "doctor"], campaign: "" }, clean(b.findings, 900) || "none listed").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim()
      : String(b.task || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim().slice(0, name === "rebecca" ? 9000 : 2000);
    if (TASKED(name) && mode === "floating" && task.length < 10) return reply(400, { error: "Give " + (name === "jenna" ? "Jenna" : name === "george" ? "George" : "Alek") + " the task or brief for this call first." }, origin);
    // Tania, Dec 7 2026: Rebecca's free-form per-call brief (>= 10 chars) -- accepted instead of a campaign below.
    const rbBrief = name === "rebecca" && rebeccaBriefOk(task) ? task : "";
    if (name === "rebecca" && b.mode === "floating" && !rbBrief) return reply(400, { error: "Give Rebecca the script or brief for this call first (at least a sentence)." }, origin);
    // Tania, Dec 27 2026: "Live calls" one-call override -- a PROMPT field (3000 chars, optional; falls back to the
    // agent's base prompt when blank) for Jenna, George, Rebecca and Jonathan. Sent as a dynamic variable only --
    // never synced into the static, Cartesia-side, 30,000-char-capped agent prompt, so it carries zero risk to
    // Jonathan's prompt (measured at ~20,600/30,000 chars after his one new override instruction line, confirmed
    // via node, not the stale "~29,900" comment above which predates this). Jonathan has no {{task}}/campaign
    // system to carry a script override, so for him alone his SCRIPT field (customScript) is folded into the same
    // custom_prompt variable rather than left unused.
    // Tania, Dec 27 2026: George's new language selector -- "auto" (default) keeps his existing English-first,
    // switch-on-trigger-phrase behavior; "es_only" forces the whole call into Spanish from his first word. Only
    // two real values ever leave this function; anything else sent collapses to the safe default.
    const languageMode = b.language === "es_only" ? "es_only" : "auto";
    const customPromptRaw = String(b.customPrompt || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim().slice(0, 3000);
    const customScriptForJonathan = name === "jonathan" ? String(b.customScript || "").replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim().slice(0, 2000) : "";
    const customPrompt = name === "jonathan" ? [customScriptForJonathan, customPromptRaw].filter(Boolean).join("\n\n") : customPromptRaw;
    // Manual calls never ran the silence/day check for Rebecca (only the auto-dialer's own copy did): a per-agent
    // silence from Voice Studio, the dialer blackout and Sundays must stop a hand-started Rebecca call too.
    if (name === "rebecca") {
      const sq = (await store.get("queue", { type: "json" })) || {};
      if (!callerAllowed("rebecca", sq.silencedAgents)) return reply(403, { error: agentSilencedToday("rebecca", sq.silencedAgents) ? "Rebecca is switched off until " + sq.silencedAgents.rebecca + " (Voice Studio silence switch)." : "Rebecca doesn't place calls right now (no Sunday calls, and the dialer blackout applies to her too)." }, origin);
    }
    if (name === "alek" && aid && !agentId("alek_pt")) { try { await alekLanguage(aid, lang, store); } catch (e) { return reply(502, { error: "Couldn't switch Alek's language: " + e.message }, origin); } }
    if (name === "rebecca" && aid && !agentId("rebecca_pt")) { try { await rebeccaLanguage(aid, lang); } catch (e) { if (lang === "pt") return reply(502, { error: "Couldn't switch Rebecca to Portuguese: " + e.message }, origin); } }
    if (!aid) return reply(400, { error: lang === "en" ? `No Cartesia agent is set for ${b.agent || "this agent"} (CARTESIA_AGENT_${name.toUpperCase() || "NAME"}).` : `${name}'s ${LANGS[lang]} version isn't created yet (AI Team > Coach > Live Cartesia agents).` }, origin);
    if (!nums.length) return reply(400, { error: "No caller-ID numbers yet (CARTESIA_FROM_NUMBER_IDS)." }, origin);
    const to = e164(b.phone);
    if (!to) return reply(400, { error: "That isn't a valid US phone number." }, origin);
    // Tania, Dec 4 2026: a manually-started call went through this action with zero industry check -- the
    // scheduled auto-dialer's own copy of this gate (now shared from dialer-plan.mjs) never ran here at all.
    // Jenna in particular is "floating" (not on the scheduled dialer outside a dated campaign), so EVERY one of
    // her real calls goes through this exact action -- this was the actual live gap, not just a hygiene issue.
    // Same allow-list, same skip-and-flag behavior, before the call is placed and before any telephony cost.
    if (COMPLIANCE_CALLERS.has(name)) {
      const chk = industryCheck({ business: b.business, name: b.leadName, campaign: b.campaign, findings: b.findings, notes: b.notes, industry: b.industry });
      if (!chk.ok) return reply(400, { error: chk.reason }, origin);
    }
    // CEO Executive Directive, Dec 5 2026: Rebecca is campaign-gated -- a manual call must carry exactly one
    // recognized, assigned campaign (b.campaign), same rule the auto-dialer enforces. CEO, Dec 6 2026: this
    // gate must never be a way to sneak a real call through without a real campaign -- so it still applies to
    // every manual call with that one exception, a declared practice call (b.practice === true, set only by
    // Voice Studio's own Practice Call page), which was never a campaign to begin with and was never meant to
    // be checked against the real campaign list.
    if (rebeccaCampaignGateApplies(name, b)) {
      // Dec 7 2026: ...or a real per-call brief from Tania (rbBrief, >= 10 chars). Neither -> still refused.
      const rbChk = rebeccaCanDialWithBrief(b.campaign, rbBrief);
      if (!rbChk.ok) return reply(400, { error: rbChk.reason }, origin);
    }
    const dnc = (await store.get("dnc", { type: "json" })) || [];
    if (dnc.includes(to)) return reply(403, { error: "This number is on the Do Not Call list." }, origin);

    // one call per lead number per day, and rotate caller IDs under the daily cap
    const day = today(), countsKey = "count-" + day, dialedKey = "dialed-" + day;
    const dialed = (await store.get(dialedKey, { type: "json" })) || [];
    if (dialed.includes(to) && !b.force) return reply(409, { error: "This number was already called today." }, origin);
    // Tania, Nov 23: same duplicate-cold-call guard as the auto-dialer -- checked by phone number AND by business +
    // doctor name (a re-entered lead can carry a different number for the same practice) -- Rachel/Rachel-out calling
    // back after someone else captured an email or a time is the one intended exception.
    // Dec 25 2026: Rebecca's follow-up (followupCall, built server-side above, never from the request) is that same
    // intended second call -- Jenna or George already called and Tania sent the email. When follow-ups moved from
    // Rachel to Rebecca (Dec 8) this guard was never told, so every one of them was refused as a "duplicate cold
    // call" and the lavender -> light grey -> Done -> Rebecca step stalled from Dec 14.
    if (!b.force && !followupCall) {
      const memo0 = await getLeadMemory(to);
      if (isDuplicateContact(memo0, name)) {
        return reply(409, { error: `Already called by ${memo0.lastAgent} on ${new Date(memo0.updatedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })} -- this would be a duplicate cold call. Pass force to call anyway.` }, origin);
      }
      const idMemo0 = await getIdentityMemory(b.business, b.leadName);
      if (isDuplicateContact(idMemo0, name)) {
        return reply(409, { error: `Already called by ${idMemo0.lastAgent} on ${new Date(idMemo0.updatedAt).toLocaleDateString("en-US", { timeZone: "America/Los_Angeles" })} (same business/doctor name, different number) -- this would be a duplicate cold call. Pass force to call anyway.` }, origin);
      }
    }
    const counts = (await store.get(countsKey, { type: "json" })) || {};
    const alekNum = String(process.env.CARTESIA_ALEK_NUMBER_ID || "").trim(), jennaNum = String(process.env.CARTESIA_JENNA_NUMBER_ID || "").trim(), camp = nums.filter((id) => id !== alekNum && id !== jennaNum);
    const chosen = String(b.fromNumberId || "").trim();
    const pick = chosen && nums.includes(chosen) ? { id: chosen } : name === "alek" && alekNum ? { id: alekNum } : name === "jenna" && jennaNum ? { id: jennaNum } : (camp.length ? camp : nums).map((id) => ({ id, n: counts[id] || 0 })).filter((x) => x.n < cap()).sort((a, b2) => a.n - b2.n)[0];
    if (!pick) return reply(429, { error: `Every number reached today's cap of ${cap()} calls. Try again tomorrow.` }, origin);

    const gate = await budgetGate(store, 1, 6);
    if (!gate.ok) return reply(402, { error: gate.why, budget: gate.summary }, origin);

    const metadata = { leadId: clean(b.leadId, 60), lead: clean(b.leadName, 120), business: clean(b.business, 160), campaign: clean(b.campaign, 120), by: email };
    let data;
    try {
      data = await cartesia("POST", "/agents/calls", V_CREATE, {
        agent_id: aid, from_number_id: pick.id,
        outbound_calls: [{ to_number: to, metadata, dynamic_variables: { lead_id: metadata.leadId, lead_name: metadata.lead, business: metadata.business, lead_state: clean(b.state, 2).toUpperCase(), website: clean(b.website, 200), findings: clean(b.findings, 900) || "none listed",
          // CEO, Dec 6 2026: Jonathan confirms the person Rachel set the appointment with, and if questioned,
          // tells them when Rachel actually booked it -- real calls get this from alek-callbacks.mjs (the real
          // booking record's createdAt); this generic "start" action only ever reaches Jonathan from a Practice
          // Call, which has no real booking to read, so it takes whatever the caller supplied and falls back to
          // a plainly test-appropriate default rather than inventing a real-sounding timeframe.
          appointment_set_at: clean(b.appointmentSetAt, 60) || "a few minutes ago", appointment_time: clean(b.appointmentTime, 60) || "in just a moment", lead_email: clean(b.leadEmail, 160), lead_memory: await leadMemoryText(to), lead_language: LANGS[lang], call_mode: TASKED(name) ? MODES[mode] : rbBrief ? MODES.floating : "standard", task: TASKED(name) && mode === "floating" ? task : rbBrief ? rbBrief : "none", industry_kind: classifyIndustry({ business: b.business, name: b.leadName, campaign: b.campaign, findings: b.findings, notes: b.notes, industry: b.industry }), compliance_topic: COMPLIANCE_TOPIC[classifyIndustry({ business: b.business, name: b.leadName, campaign: b.campaign, findings: b.findings, notes: b.notes, industry: b.industry })], compliance_topic_es: COMPLIANCE_TOPIC_ES[classifyIndustry({ business: b.business, name: b.leadName, campaign: b.campaign, findings: b.findings, notes: b.notes, industry: b.industry })],
          ...(name === "rebecca" ? (() => { const rb = campaignScriptFor(b.campaign); return { campaign_label: rb.ok ? rb.label : "", campaign_script: rb.ok ? rb.script : "" }; })() : {}),
          // CSO directive, Dec 6 2026, item #4: George's Spanish script moved out of his static Cartesia prompt
          // (to make room under the character cap) into this per-call dynamic variable instead -- same proven
          // pattern as Rebecca's campaign_script above. Sent on every george call, English or Spanish, so it's
          // there regardless of which language the lead ends up speaking; his HOW section already tells him to
          // translate YOUR SCRIPT himself if this ever comes back empty, so a plumbing gap degrades gracefully.
          ...(name === "george" ? { spanish_script: GEORGE_SPANISH_SCRIPT, language_mode: languageMode } : {}),
          ...(["jenna", "george", "rebecca", "jonathan"].includes(name) ? { custom_prompt: customPrompt || "none" } : {}) } }],
        ringing_timeout_seconds: 30, max_call_duration_minutes: 10
      });
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
    const r0 = (data.calls || [])[0] || {};
    if (!r0.agent_call_id) return reply(502, { error: "Cartesia didn't start the call: " + clean(r0.error && (r0.error.message || r0.error) || "unknown", 200) }, origin);
    counts[pick.id] = (counts[pick.id] || 0) + 1; dialed.push(to);
    await store.setJSON(countsKey, counts); await store.setJSON(dialedKey, dialed);
    await budgetRecord(store, { id: r0.agent_call_id, agent: name, by: email, maxMin: 6 });
    await startWatch(r0.agent_call_id, name, to, { business: b.business || "", docName: b.leadName || "" });
    if (followupCall) { // Rachel's follow-up now called by Rebecca: mark it so it can't be called twice and reportFinished() still reports it
      try { const fl2 = (await store.get("rachel-followups", { type: "json" })) || [], f2 = fl2.find((x) => x.id === followupCall.id); if (f2 && f2.status === "scheduled") { f2.status = "called"; f2.callId = r0.agent_call_id; f2.calledAt = new Date().toISOString(); f2.caller = "rebecca"; await store.setJSON("rachel-followups", fl2); } } catch (e) {}
    }
    return reply(200, { callId: r0.agent_call_id, to, fromNumberId: pick.id, agent: name, lang }, origin);
  }

  // ---------- read one call (status, transcript, summary) ----------
  if (b.action === "get") {
    const id = clean(b.callId, 120);
    if (!/^[\w-]+$/.test(id)) return reply(400, { error: "Bad call id." }, origin);
    try { return reply(200, { call: slimCall(await cartesia("GET", "/agents/calls/" + encodeURIComponent(id), V_READ)) }, origin); }
    catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }


  // ---------- end-of-cycle report: percentages per outbound agent, the money, and a copy for Clara ----------
  if (b.action === "cycle_report") {
    const OUT = ["monica", "george", "rebecca", "alek", "jenna"];
    const IVR = /press \d|dial it|listen carefully|remain on the line|your party's extension|press one|press zero/i;
    // Tania, Nov 11: only count an email a LIVE person actually gave the agent. Voicemail greetings read out
    // their own address, and "at" inside a phone number used to count as one, which inflated the numbers.
    const REAL_EMAIL = /[A-Za-z0-9._%+-]+@\s?[A-Za-z0-9.-]+\.\s?[A-Za-z]{2,}/;
    const SPELLED_EMAIL = /\b[A-Za-z0-9._%+-]{2,}\s+at\s+([A-Za-z][A-Za-z0-9.-]*\.\s?[A-Za-z]{2,})\b/i;
    const GREETING = /leave a (name|message)|after the tone|you have reached|thank you for calling|currently unavailable|we have missed you|our office hours|please feel free to (visit|reach)|press \d|visit (us|the website)/i;
    const gaveEmail = (t) => {
      for (let i = 0; i < t.length; i++) {
        const u = t[i]; if (u.role !== "user") continue;
        const txt = String(u.text || "");
        if (txt.length > 170 || GREETING.test(txt) || /www\.|https?:/i.test(txt)) continue;
        if (!t.slice(0, i).some((x) => x.role === "assistant" && String(x.text || "").trim())) continue;
        const m1 = txt.match(REAL_EMAIL); if (m1) return true;
        const m2 = txt.match(SPELLED_EMAIL); if (m2 && !/^\d/.test(m2[1])) return true;
      }
      return false;
    };
    const DNC = /take me off|do not call|don'?t call (me|us)|remove (me|us) from|stop calling/i;
    const since = b.since ? new Date(Number(b.since) || b.since) : null;
    const per = {}, T = { placed: 0, answered: 0, live: 0, email: 0, hung: 0, dnc: 0, vm: 0 };
    for (const name of OUT) {
      const aid = agentId(name);
      const p = { placed: 0, answered: 0, live: 0, email: 0, hung: 0, dnc: 0, vm: 0 };
      if (aid) {
        const q = new URLSearchParams({ agent_id: aid, limit: "100", expand: "transcript" });
        if (since && !isNaN(since)) q.set("start_time_gte", since.toISOString());
        try {
          const d = await cartesia("GET", "/agents/calls?" + q.toString(), V_READ);
          for (const raw of (d.data || [])) {
            const c = slimCall(raw); if (!c) continue;
            p.placed++;
            const t = (c.transcript || []).filter((x) => x.text && String(x.text).trim());
            const ut = t.filter((x) => x.role === "user").map((x) => x.text).join(" ");
            if (c.endReason === "voicemail_detected" || /leave a message|after the tone/i.test(ut)) { p.vm++; continue; }
            if (!t.some((x) => x.role === "user")) continue;
            p.answered++;
            // A call can open with a phone menu and still reach a person, so check for the email first:
            // if someone gave one, it was a real conversation whatever the greeting sounded like.
            const gotEmail = gaveEmail(t);
            if (!gotEmail && IVR.test(t.filter((x) => x.role === "user").slice(0, 4).map((x) => x.text).join(" "))) continue;
            p.live++;
            if (gotEmail) p.email++;
            if (DNC.test(ut)) p.dnc++;
            if (c.endReason === "client_hangup") p.hung++;
          }
        } catch (e) { p.error = clean(e.message, 120); }
      }
      per[name] = p;
      for (const k of ["placed", "answered", "live", "email", "hung", "dnc", "vm"]) T[k] += p[k];
    }
    const bud = budgetSummary(await loadBudget(store));
    const pct = (x, y) => (y ? Math.round((100 * x) / y) + "%" : "0%");
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const lines = [];
    lines.push("## End-of-cycle call report - " + (bud.cycle || "this cycle"));
    lines.push("");
    lines.push("**Money:** $" + (bud.spentUsd || 0).toFixed(2) + " spent of $" + (bud.stopAt || 0) +
      " | " + (bud.minutes || 0) + " minutes used, " + (bud.minutesLeft || 0) + " left" +
      " | appointments booked: " + ((bud.counts && bud.counts.booked) || 0));
    lines.push("");
    lines.push("| Agent | Placed | Answered | Voicemail | Real talks | Gave email | Hung up | Do not call |");
    lines.push("|---|---|---|---|---|---|---|---|");
    for (const name of OUT) {
      const p = per[name];
      lines.push("| " + cap(name) + " | " + p.placed + " | " + pct(p.answered, p.placed) + " | " + pct(p.vm, p.placed) +
        " | " + p.live + " | " + pct(p.email, p.live) + " | " + pct(p.hung, p.live) + " | " + pct(p.dnc, p.live) + " |");
    }
    lines.push("| **All four** | **" + T.placed + "** | **" + pct(T.answered, T.placed) + "** | **" + pct(T.vm, T.placed) +
      "** | **" + T.live + "** | **" + pct(T.email, T.live) + "** | **" + pct(T.hung, T.live) + "** | **" + pct(T.dnc, T.live) + "** |");
    lines.push("");
    lines.push("Appointments are counted by the booking tool, not by the transcript. " +
      "\"Real talks\" excludes voicemail and calls that only reached a phone menu.");
    const text = lines.join("\n");
    let sentToClara = false;
    if (b.toClara !== false) {
      try {
        await addMessages("clara", [{ role: "agent", text: "Tania's end-of-cycle call report:\n\n" + text +
          "\n\nClara: look at the cost per email and per appointment, and tell Tania plainly whether this cycle was worth the spend and what she should change." }]);
        sentToClara = true;
      } catch (e) {}
    }
    try { await store.setJSON("cycle-report-last", { at: new Date().toISOString(), text, per, totals: T, budget: bud }); } catch (e) {}
    return reply(200, { report: text, per, totals: T, budget: bud, sentToClara }, origin);
  }


  // ---------- temporary instructions for Rebecca, Jenna and Rachel (Tania, Dec 22 2026) ----------
  // Additive and separate from the script: one marked block at the end of the live phone prompt (see lib/temp-instructions.mjs).
  if (b.action === "temp_list" || b.action === "temp_add" || b.action === "temp_remove") {
    const name = String(b.agent || "").toLowerCase();
    if (!TEMP_AGENTS.includes(name)) return reply(400, { error: "Temporary instructions are for Rebecca, Jenna and Rachel." }, origin);
    const st = teamStore(), now = Date.now();
    const all = (await st.get("temp-instructions", { type: "json" }).catch(() => null)) || {};
    const before = Array.isArray(all[name]) ? all[name] : [];
    let list = before, sync = null;
    if (b.action === "temp_add") {
      const text = cleanTempText(b.text);
      if (text.length < 3) return reply(400, { error: "Type the instruction first." }, origin);
      let until = 0;
      if (b.until) {
        until = Number(b.until);
        if (!(until > now)) return reply(400, { error: "Pick an end time in the future, or leave it blank." }, origin);
        if (until > now + TEMP_MAX_DAYS * 86400000) return reply(400, { error: "The end time can be at most " + TEMP_MAX_DAYS + " days away." }, origin);
      }
      const live = activeTemp(before, now);
      if (live.length >= TEMP_MAX_ACTIVE) return reply(400, { error: name[0].toUpperCase() + name.slice(1) + " already has " + TEMP_MAX_ACTIVE + " temporary instructions. Remove one first." }, origin);
      list = live.concat([{ id: "ti_" + crypto.randomBytes(5).toString("hex"), text, until, at: now }]);
    } else if (b.action === "temp_remove") {
      list = before.filter((x) => x && x.id !== String(b.id || ""));
      if (list.length === before.length) return reply(404, { error: "That instruction is already gone." }, origin);
    } else {
      list = activeTemp(before, now);
    }
    const changed = b.action !== "temp_list" || list.length !== before.length;
    const delivery = TEMP_PROMPT_AGENTS.includes(name) ? "prompt" : "call";
    if (changed) {
      if (delivery === "prompt") {
        try { sync = (await reconcileTemp([name], { [name]: list }, tempIo(), now))[name]; } catch (e) { sync = { updated: 0, skipped: 0, errors: [clean(e.message, 120)] }; }
        if (b.action === "temp_add" && sync.errors.length) { // all or nothing: put the live prompt back the way it was
          try { await reconcileTemp([name], { [name]: activeTemp(before, now) }, tempIo(), now); } catch (e) {}
          return reply(502, { error: "I could not put that on " + name[0].toUpperCase() + name.slice(1) + "'s phone line, so nothing was saved: " + sync.errors[0] + "." }, origin);
        }
      }
      all[name] = list; await st.setJSON("temp-instructions", all);
    }
    return reply(200, { ok: true, agent: name, items: activeTemp(list, now).map((x) => ({ id: x.id, text: x.text, until: x.until || 0, at: x.at || 0 })), max: TEMP_MAX_ACTIVE, maxChars: TEMP_MAX_CHARS, delivery, sync }, origin);
  }

  // ---------- re-attach Tania's coaching notes to the live phone agents ----------
  // The notes live in the AI Office store; the phone prompt only holds a copy, and any full write of the
  // instructions (Brain editor, agent setup, a prompt rewrite) drops it. This puts the copy back.
  // NOTE: these two markers must stay identical to the ones in functions/team.mjs.
  if (b.action === "notes_resync") {
    const NOTES_START = "=== TANIA'S COACHING NOTES = CORRECTIONS (your brain). Each note corrects HOW you do something in your script. It does not change your script, your opening or your personality, and it is never extra words or sentences to add. Never duplicate a word, a sentence or a question: if a note covers something your script also says, say it once, the corrected way. ===";
    const NOTES_END = "=== END OF TANIA'S COACHING NOTES ===";
    const PHONE = ["monica", "george", "rebecca", "alek", "jenna", "rachel"];
    const all = (await teamStore().get("brain-notes", { type: "json" })) || {};
    const only = Array.isArray(b.agents) && b.agents.length
      ? b.agents.map((x) => String(x).toLowerCase()).filter((x) => PHONE.includes(x))
      : PHONE;
    const dry = b.dryRun === true;
    const out = {};
    for (const name of only) {
      const notes = (all[name] || []).filter((n) => n && n.note);
      const info = { notes: notes.length, updated: 0, skipped: 0, errors: [], text: notes.map((n) => n.note) };
      const block = notes.length ? NOTES_START + "\n" + notes.map((n) => "- " + n.note).join("\n") + "\n" + NOTES_END : "";
      for (const lang of ["en", "es", "pt"]) {
        const id = agentId(agentKey(name, LANGS && LANGS[lang] ? lang : "en"));
        if (!id) continue;
        try {
          const cur = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
          const ins = String(((cur.config || (cur.agent && cur.agent.config)) || {}).instructions || "");
          const a = ins.indexOf(NOTES_START), z = ins.indexOf(NOTES_END);
          const base = (a >= 0 && z > a ? ins.slice(0, a) + ins.slice(z + NOTES_END.length) : ins).trim();
          if (base.length < 200) { info.errors.push("prompt looks empty"); continue; }
          const next = block ? base + "\n\n" + block : base;
          if (next === ins) { info.skipped++; continue; }
          if (next.length > 30000) { info.errors.push("would be " + next.length + " characters, over the 30,000 limit"); continue; }
          if (!dry) await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { instructions: next } });
          info.updated++;
        } catch (e) { info.errors.push(clean(e.message, 120)); }
      }
      out[name] = info;
    }
    return reply(200, { dryRun: dry, agents: out }, origin);
  }

  // ---------- list recent calls for one agent (to backfill the call log) ----------
  if (b.action === "list") {
    const name = String(b.agent || "").toLowerCase(), aid = agentId(name);
    if (!aid || !AGENTS.includes(name.split("_")[0])) return reply(400, { error: "Unknown agent." }, origin);
    const q = new URLSearchParams({ agent_id: aid, limit: String(Math.max(1, Math.min(100, parseInt(b.limit, 10) || 50))), expand: "transcript" });
    if (b.since) q.set("start_time_gte", new Date(Number(b.since) || b.since).toISOString());
    try {
      const d = await cartesia("GET", "/agents/calls?" + q.toString(), V_READ);
      const calls = (d.data || []).map(slimCall);
      // Tania, Dec 17 2026: her hot/confirmed-appointment flag (the same thing that turns a WorkPilot lead
      // orange) rides along on Jonathan's own call list here too, so she can see it in Voice Studio without
      // a separate message -- he still never messages her about it, per her own words.
      if (name === "jonathan" && calls.length) {
        try {
          const vs = getStore({ name: "voice-studio", consistency: "strong" });
          const cbs = (await vs.get("callbacks", { type: "json" })) || [];
          for (const c of calls) {
            const cb = cbs.find((x) => x.callId === c.id);
            c.orange = !!(cb && cb.jhot && (await confirmedAppointment(vs, cb.leadId || "", cb.phone || c.to || c.from, c.start)));
          }
        } catch (e) {}
      }
      return reply(200, { agent: name, calls, hasMore: !!d.has_more }, origin);
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- read one agent's live Cartesia settings (instructions, voice) ----------
  if (b.action === "agent_get") {
    const name = String(b.agent || "").toLowerCase(), id = AGENTS.includes(name) ? agentId(agentKey(name, LANGS[b.lang] ? b.lang : "en")) : "";
    if (!id) return reply(400, { error: "No Cartesia agent is linked for " + (b.agent || "that agent") + "." }, origin);
    try {
      const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
      const cfg = d.config || (d.agent && d.agent.config) || {};
      const exp = (await teamStore().get("script-expiry", { type: "json" }).catch(() => null)) || {};
      return reply(200, { agent: name, id, name: d.name || "", instructions: cfg.instructions || "", language: cfg.language || null, voiceId: (cfg.audio && cfg.audio.output && cfg.audio.output.voice_id) || "", initialMessage: cfg.initial_message || null, scriptExpiry: exp[name] || null }, origin);
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- call quality report from Cartesia's own per-turn timings ----------
  // greeting latency = end of the first person turn -> start of the agent's first audio; reply latency = the same for later turns.
  if (b.action === "latency_report") {
    const since = new Date(Number(b.since) || Date.now() - 6 * 3600e3).toISOString(), until = b.until ? new Date(Number(b.until)).toISOString() : "";
    const names = (Array.isArray(b.agents) && b.agents.length ? b.agents : ["monica", "george", "rebecca", "alek", "jenna", "rachelout"]).filter((x) => AGENTS.includes(x));
    const greet = [], reply_ = [], llm = [], ttfb = [], per = []; let calls = 0, humanCalls = 0, noGreeting = 0, interruptedGreeting = 0;
    for (const n of names) { const aid = agentId(n); if (!aid) continue;
      let list = []; try { const q = new URLSearchParams({ agent_id: aid, limit: "100", start_time_gte: since }); list = ((await cartesia("GET", "/agents/calls?" + q, V_READ)).data || []).filter((c) => !until || String(c.start_time || "") < until); } catch (e) { continue; }
      for (const c0 of list) { calls++;
        let c; try { c = await cartesia("GET", "/agents/calls/" + encodeURIComponent(c0.id), V_READ); } catch (e) { continue; }
        const t = (c.transcript || []).filter((x) => x.role !== "system" || x.log_metric);
        t.forEach((x) => { if (x.log_metric && x.log_metric.name === "llm_first_text_ms") llm.push(x.log_metric.value); if (x.tts_ttfb) ttfb.push(x.tts_ttfb * 1000); });
        const turns = t.filter((x) => x.role === "user" || x.role === "assistant");
        const human = turns.find((x) => x.role === "user" && /how (can|may) i (help|assist)|speaking|this is|good (morning|afternoon)|hello|law (office|firm)|dental|chiropractic|office of/i.test(x.text || "") && !/press \d|para espa|if you know|leave a message|after the (tone|beep)|is not available|office hours|stay on the line|your call is|please hold|extension|recorded|monitored|is now closed|business hours/i.test(x.text || ""));
        if (!human) continue; humanCalls++;
        let first = true;
        for (let i = turns.indexOf(human); i < turns.length; i++) { const u = turns[i]; if (u.role !== "user") continue; const a = turns.slice(i + 1).find((x) => x.role === "assistant" && String(x.text || "").trim()); if (!a) { if (first) { noGreeting++; per.push({ agent: n, callId: c.id, issue: "no greeting after a live person" }); } break; }
          const gap = (a.start_timestamp - u.end_timestamp) * 1000; if (gap < -500 || gap > 60000) { first = false; continue; }
          (first ? greet : reply_).push(gap); if (first) { if (a.was_interrupted) interruptedGreeting++; if (gap > 3000) per.push({ agent: n, callId: c.id, issue: "greeting " + Math.round(gap) + " ms after the person finished" }); }
          first = false; }
      } }
    const st = (arr) => { const v = arr.slice().sort((x, y) => x - y); const q = (p) => v.length ? Math.round(v[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))]) : null; return { n: v.length, p50: q(0.5), p95: q(0.95), max: v.length ? Math.round(v[v.length - 1]) : null, over3s: v.filter((x) => x > 3000).length }; };
    return reply(200, { since, calls, callsWithLivePerson: humanCalls, greeting: st(greet), replies: st(reply_), llmFirstText: st(llm), ttsFirstAudio: st(ttfb), noGreeting, interruptedGreeting, slowOrMissed: per.slice(0, 30) }, origin);
  }

  // ---------- what timing/event data Cartesia keeps for one call (field names and timestamps only) ----------
  if (b.action === "call_raw") {
    const id = clean(b.callId, 120); if (!/^[\w-]+$/.test(id)) return reply(400, { error: "Bad call id." }, origin);
    try { const d = await cartesia("GET", "/agents/calls/" + encodeURIComponent(id), V_READ); const t = Array.isArray(d.transcript) ? d.transcript : [];
      return reply(200, { keys: Object.keys(d), transcriptKeys: t[0] ? Object.keys(t[0]) : [], sample: t.slice(0, 6).map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== "text"))), events: d.events ? (Array.isArray(d.events) ? d.events.slice(0, 20) : Object.keys(d.events)) : null }, origin); }
    catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- Cartesia's model catalog (speed and price per model) ----------
  if (b.action === "agent_models") {
    try { const d = await cartesia("GET", "/v1/agents/models", V_READ); return reply(200, { models: d.data || d.models || d }, origin); }
    catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }
  // ---------- switch the speaking brain (LLM) for phone agents ----------
  if (b.action === "agent_model_set") {
    const model = String(b.model || "").slice(0, 80), names = (Array.isArray(b.agents) ? b.agents : []).map((x) => String(x).toLowerCase()).filter((x) => AGENTS.includes(x));
    if (!/^[a-z0-9.\-_:\/]+$/i.test(model) || !names.length) return reply(400, { error: "Pick a model and agents." }, origin);
    const done = [];
    for (const n of names) for (const k of [n, n + "_es", n + "_pt"]) { const id = agentId(k); if (!id) continue;
      const cfg = { model: { id: model, fallback_strategy: { type: "auto" } } };
      if (b.turn) cfg.turn = { inactivity_check_in_secs: Math.max(5, Math.min(60, Number(b.turn.checkIn) || 5)), inactivity_end_call_secs: Math.max(20, Math.min(240, Number(b.turn.endCall) || 120)) }; // Nov 16: 5 s check-in = no dead air once a person is talking; the rules keep it silent before that
      try { await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: cfg }); done.push(k); } catch (e) { done.push(k + ": " + e.message.slice(0, 80)); } }
    return reply(200, { done }, origin);
  }

  // ---------- read an agent's full config (no instructions text) to check speed settings ----------
  // Tania, Nov 16: keep each agent's name in Cartesia matching the last names she set (display only, nothing the caller hears).
  if (b.action === "agent_rename") {
    const name = String(b.agent || "").toLowerCase(), id = AGENTS.includes(name) ? agentId(name) : "";
    const label = clean(b.label, 120);
    if (!id || label.length < 3) return reply(400, { error: "Pick an agent and a name." }, origin);
    try { await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { name: label }); return reply(200, { ok: true, agent: name, label }, origin); }
    catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }
  // ---------- set an inbound-only agent's fixed greeting (Cartesia initial_message), e.g. Sebastien/Rachel ----------
  if (b.action === "agent_greeting") {
    const name = String(b.agent || "").toLowerCase(), id = AGENTS.includes(name) ? agentId(agentKey(name, LANGS[b.lang] ? b.lang : "en")) : "";
    const greeting = clean(b.greeting, 400);
    if (!id || greeting.length < 10) return reply(400, { error: "Pick an agent and a greeting." }, origin);
    try { await cartesia("PATCH", "/v1/agents/" + encodeURIComponent(id), V_READ, { config: { initial_message: greeting } }); return reply(200, { ok: true, agent: name, greeting }, origin); }
    catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }
  if (b.action === "agent_raw") {
    const name = String(b.agent || "").toLowerCase(), id = AGENTS.includes(name) ? agentId(name) : "";
    if (!id) return reply(400, { error: "Unknown agent." }, origin);
    try { const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ); const cfg = JSON.parse(JSON.stringify(d.config || (d.agent && d.agent.config) || {})); const len = String(cfg.instructions || "").length; delete cfg.instructions; return reply(200, { instructionsChars: len, config: cfg, top: Object.keys(d) }, origin); }
    catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- read-only: the tools attached to one agent (name, description, url, id) so a prompt problem can be traced to a tool ----------
  if (b.action === "agent_tools") {
    const name = String(b.agent || "").toLowerCase(), id = AGENTS.includes(name) ? agentId(name) : "";
    if (!id) return reply(400, { error: "Unknown agent." }, origin);
    try {
      const d = await cartesia("GET", "/v1/agents/" + encodeURIComponent(id), V_READ);
      const cfg = d.config || (d.agent && d.agent.config) || {};
      const ids = (cfg.tools || []).map((t) => t && t.id).filter(Boolean);
      let all = [];
      for (const pth of ["/agents/tools", "/v1/agents/tools"]) { try { const l = await cartesia("GET", pth, V_READ); all = Array.isArray(l) ? l : (l.data || l.tools || []); if (all.length) break; } catch (e) {} }
      const byId = {}; for (const t of all) byId[t.id] = t;
      for (const tid of ids) { if (byId[tid]) continue; for (const pth of ["/agents/tools/" + encodeURIComponent(tid), "/v1/agents/tools/" + encodeURIComponent(tid)]) { try { const one = await cartesia("GET", pth, V_READ); const t1 = (one && (one.data || one.tool)) || one; if (t1 && (t1.name || t1.id)) { byId[tid] = t1; break; } } catch (e) {} } }
      const out = ids.map((tid) => { const t = byId[tid] || {}; const sch = t.api_schema || {}; return { id: tid, name: clean(t.name, 80), description: clean(t.description, 900), type: t.type || "", url: clean(sch.url || (t.webhook && t.webhook.url) || t.url || "", 200), method: clean(sch.method || "", 10), pre_tool_speech: t.pre_tool_speech || "", execution_mode: t.execution_mode || "", timeout_secs: t.response_timeout_secs == null ? "" : t.response_timeout_secs, known: !!byId[tid], updated_at: t.updated_at || "" }; });
      const allTools = all.map((t) => ({ id: t.id, name: clean(t.name, 80), description: clean(t.description, 160), url: clean((t.api_schema && t.api_schema.url) || "", 160), updated_at: t.updated_at || "" }));
      return reply(200, { agent: name, tools: out, allTools }, origin);
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- voices to choose from (for a new agent); lang "es" lists native Spanish voices ----------
  if (b.action === "voices") {
    try {
      const vl = b.lang === "es" || b.lang === "pt" ? b.lang : "en";
      let raw = [];
      for (const q of (vl === "en" ? ["/voices?limit=100"] : ["/voices?limit=100&language=" + vl, "/voices?limit=100"])) {
        try { const d = await cartesia("GET", q, V_READ); raw = (Array.isArray(d) ? d : d.data || []).filter((v) => vl === "en" ? (!v.language || v.language === "en") : String(v.language || "").startsWith(vl)); if (raw.length) break; } catch (e) {}
      }
      const list = raw.map((v) => ({ id: v.id, name: v.name || "", gender: v.gender || "", language: v.language || "", description: clean(v.description, 140) }));
      const want = String(b.gender || "").toLowerCase(), g = /^f/.test(want) ? /^(fem|female|woman)/ : /^m/.test(want) ? /^(masc|male|man)/ : null;
      return reply(200, { voices: (g ? list.filter((v) => g.test(String(v.gender).toLowerCase())) : list).slice(0, 40) }, origin);
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- create a new calling agent (copies Mariska's/"rebecca" key's tools, model and safety switches -- the oldest built agent, kept as the clone template) ----------
  if (b.action === "agent_create") {
    const name = String(b.agent || "").toLowerCase();
    if (!AGENTS.includes(name)) return reply(400, { error: "Unknown agent name." }, origin);
    const lang = LANGS[b.lang] ? b.lang : "en";
    if (!(ALLOWED_LANGS[name] || ["en"]).includes(lang)) return reply(400, { error: `${name} isn't set up to call in ${LANGS[lang]}.` }, origin);
    const key = agentKey(name, lang);
    if (agentId(key)) return reply(409, { error: name[0].toUpperCase() + name.slice(1) + (lang === "en" ? "" : " (" + LANGS[lang] + ")") + " already has a Cartesia agent." }, origin);
    // a language version starts from the same person's English agent; a brand-new agent starts from Mariska's
    const fromId = lang !== "en" ? agentId(name) : agentId(String(b.from || (name === "jonathanin" ? "jonathan" : "rebecca")).toLowerCase()); // Dec 11: Jonathan's inbound agent starts from his own (same voice and settings)
    if (!fromId) return reply(400, { error: lang !== "en" ? "Create or link the English version first." : "Mariska's Cartesia agent is needed as the starting point." }, origin);
    let ins = String(b.instructions || "").trim();
    if (!ins && name === "jonathanin" && CALL_BLOCKS.jonathanin) ins = withPhoneRules(CALL_BLOCKS.jonathanin.join("\n\n"), "jonathanin"); // built from the version-controlled source
    if (lang !== "en" && ins.length < 200) {
      const src0 = await cartesia("GET", "/v1/agents/" + encodeURIComponent(fromId), V_READ).catch(() => null);
      ins = String(((src0 && (src0.config || (src0.agent && src0.agent.config))) || {}).instructions || "").trim();
    }
    if (lang !== "en" && LANG_RULE[lang] && !ins.startsWith("LANGUAGE")) ins = LANG_RULE[lang] + "\n\n" + ins;
    if (ins.length < 200 || ins.length > 30000) return reply(400, { error: "The new agent needs her full instructions (script)." }, origin);
    try {
      const src = await cartesia("GET", "/v1/agents/" + encodeURIComponent(fromId), V_READ);
      const c = src.config || (src.agent && src.agent.config) || {};
      const config = {};
      for (const k of ["language", "audio", "model", "tools", "system_tools", "turn", "timezone"]) if (c[k] !== undefined) config[k] = JSON.parse(JSON.stringify(c[k]));
      config.instructions = ins;
      config.initial_message = null;
      if (name === "jonathanin" && Array.isArray(config.tools)) config.tools = []; // a private consultation line: no booking or calendar tools
      // English agent: keep its own language settings. Spanish = Latin American (es-MX) only; Portuguese = Brazil (pt-BR) only.
      const langTries = lang === "en" ? [config.language || null] : lang === "es" ? [{ primary: "es-MX" }, { primary: "es", additional: [] }, { primary: "es" }] : [{ primary: "pt-BR" }, { primary: "pt", additional: [] }, { primary: "pt" }];
      if (b.voiceId && /^[\w-]{8,80}$/.test(String(b.voiceId))) { config.audio = config.audio || {}; config.audio.output = Object.assign({}, config.audio.output || {}, { voice_id: String(b.voiceId) }); }
      const label = (clean(b.displayName, 60) || (name[0].toUpperCase() + name.slice(1))) + (lang === "en" ? "" : " - " + (lang === "es" ? "Español" : "Português"));
      let made = null, lastErr = null;
      for (const lt of langTries) {
        if (lt) config.language = lt; else delete config.language;
        try { made = await cartesia("POST", "/v1/agents", V_READ, { name: label + " (WebSwan)", description: clean(b.description, 300) || "Created from WebSwan Voice Studio", config }); break; } catch (e) { lastErr = e; }
      }
      if (!made) throw lastErr || new Error("Cartesia refused the new agent.");
      const newId = made.id || (made.agent && made.agent.id) || "";
      if (!newId) return reply(502, { error: "Cartesia didn't return the new agent's id." }, origin);
      EXTRA_IDS[key] = newId; await store.setJSON("agent-ids", EXTRA_IDS);
      return reply(200, { ok: true, agent: name, lang, id: newId }, origin);
    } catch (e) { return reply(502, { error: "Cartesia: " + e.message }, origin); }
  }

  // ---------- play a call recording (streams the WAV from Cartesia) ----------
  if (b.action === "audio") {
    const id = clean(b.callId, 120);
    if (!/^[\w-]+$/.test(id)) return reply(400, { error: "Bad call id." }, origin);
    const r = await fetch(API + "/agents/calls/" + encodeURIComponent(id) + "/audio", { headers: { "Authorization": "Bearer " + process.env.CARTESIA_API_KEY, "X-API-Key": process.env.CARTESIA_API_KEY, "Cartesia-Version": V_READ } });
    if (!r.ok) return reply(r.status === 404 ? 404 : 502, { error: r.status === 404 ? "No recording for this call yet." : "Cartesia recording error " + r.status }, origin);
    return new Response(r.body, { status: 200, headers: { "Content-Type": r.headers.get("content-type") || "audio/wav", ...cors(origin) } });
  }

  return reply(400, { error: "Unknown action." }, origin);
};

// redeploy nudge 1794338552
