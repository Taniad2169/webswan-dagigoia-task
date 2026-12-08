// v3 (Nov 18): needs WORKPILOT_SYNC_CLIENT_EMAIL + WORKPILOT_SYNC_PRIVATE_KEY on webswan-billing (dedicated GCP service account, not the Firebase web key).
// AI calls -> WorkPilot: every 15 minutes, every finished call by Rebecca, Monica, George, Alek (outbound)
// and Rachel (inbound) becomes a row in WorkPilot's "From AI Calls (Voice Studio)" list (blue), with the agent's
// name, the outcome (Hang up, Call back, Voicemail, Talked, Email captured, Transferred to Rachel, Got Rachel's number,
// Appointment booked, Do not call),
// the summary and what the person said, so Tania can follow up herself.
// Netlify env (set by Tania): WORKPILOT_SYNC_CLIENT_EMAIL, WORKPILOT_SYNC_PRIVATE_KEY -- the workpilot-sync GCP service
// account (Cloud Datastore User on webswan-marketing). This talks to Firestore over IAM, not Firestore Security Rules,
// so it can read AND update existing lead docs -- the old anonymous Firebase sign-in could create a lead but not update
// one on a repeat call, which is why some recordings never made it into WorkPilot.
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { TEST_PHONES, testKind, resolveCallTarget, realLeadFields, mergeCallComment, twoSidedTranscript, isEmailOutcome, lavenderDecision, mergeLog, callIsFinished } from "../lib/wp-sync-helpers.mjs";

// Tania, Nov 16: no more all-night runs (Netlify credits). Weekdays 6am-4pm Pacific (14-23 UTC); each run looks back 72 hours,
// so calls after the last run (evenings, Friday) still reach WorkPilot the next weekday morning.
export const config = { schedule: "*/15 14-23 * * 1-5" };
const API = "https://api.cartesia.ai";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
const PROJECT = process.env.WORKPILOT_FIREBASE_PROJECT || "webswan-marketing";
// Nov 16: Jenna was missing here, so her calls never reached WorkPilot even though WorkPilot can send her leads.
// Dec 7 2026: Jonathan (compliance callbacks, dialed from the callback calendar) was missing, so his calls never synced. His Cartesia agent id
// resolves like everyone else's below: CARTESIA_AGENT_JONATHAN || agent-ids.jonathan.
const AGENTS = [["rebecca", "Rebecca"], ["rebeccain", "Rebecca (inbound)"], ["monica", "Monica"], ["george", "George"], ["alek", "Alek"], ["jenna", "Jenna"], ["jonathan", "Jonathan"], ["rachel", "Rachel"], ["rachelout", "Rachel (follow-up)"]];
const digits = (p) => String(p || "").replace(/\D/g, "").slice(-10);
// Tania's own phones (TEST_PHONES, wp-sync-helpers.mjs): calls to/from these are now synced, tagged test:"true" (they used to be dropped silently).
const DNC_RE = /don'?t call|do not call|remove (me|us|our)|take (me|us) off|stop calling/;
const pretty = (p) => { const d = digits(p); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(p || ""); };
// Tania, Nov 19: never let a phone number, or a bare category word like “dentist”, stand in as a lead’s name --
// that’s exactly what was showing up as the “name” in WorkPilot and tripping the push-to-agent validation later.
const BARE_CATEGORY_WORDS = new Set(["dentist", "dentists", "doctor", "doctors", "physician", "physicians", "chiropractor", "chiropractors", "chiropractic", "attorney", "attorneys", "lawyer", "lawyers", "law firm", "clinic", "dermatologist", "dermatologists", "dermatology", "plumber", "plumbers", "plumbing", "electrician", "electricians", "contractor", "contractors", "medical", "practice", "office", "business", "company", "dental", "surgeon", "surgeons"]);
function usableName(v) {
  const s = String(v || "").trim();
  if (!s) return "";
  const d = s.replace(/\D/g, "");
  const compact = s.replace(/\s/g, "");
  if (d.length >= 7 && d.length / Math.max(1, compact.length) > 0.6) return ""; // mostly a phone number
  if (BARE_CATEGORY_WORDS.has(s.toLowerCase())) return ""; // just a category, not a name
  return s;
}

// Tania, Nov 18: service-account auth (replaces the old anonymous-Firebase-sign-in idToken()). Signs a short-lived
// JWT with the workpilot-sync service account's private key and exchanges it for a Google OAuth2 access token
// scoped to Firestore -- this goes through Google Cloud IAM, not Firestore Security Rules, so it can update an
// existing lead (not just create one). Cached in memory for the life of the function instance (tokens last 1 hour).
let cachedToken = null, cachedExp = 0;
async function serviceAccountToken() {
  if (cachedToken && Date.now() < cachedExp - 60000) return cachedToken;
  const email = process.env.WORKPILOT_SYNC_CLIENT_EMAIL;
  const pkey = String(process.env.WORKPILOT_SYNC_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  if (!email || !pkey) throw new Error("WORKPILOT_SYNC_CLIENT_EMAIL / WORKPILOT_SYNC_PRIVATE_KEY is not set on webswan-billing in Netlify");
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iss: email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const signature = crypto.createSign("RSA-SHA256").update(unsigned).sign(pkey).toString("base64url");
  const jwt = unsigned + "." + signature;
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + encodeURIComponent(jwt) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error("WorkPilot sync auth failed: " + ((d.error_description || d.error) || r.status));
  cachedToken = d.access_token; cachedExp = now * 1000 + (d.expires_in || 3600) * 1000;
  return cachedToken;
}

// Phone menus ("press 1"), voicemail greetings and AI/virtual receptionists are not people: those calls stay blue in WorkPilot.
const IVR = /(press (one|two|three|four|five|six|seven|eight|nine|zero|pound|star|\d)|para espa(ñ|n)ol|listen carefully|menu (has|options) (have )?changed|menu options|dial by name|(dial|enter) (the|your) (party'?s )?extension|your call is important|please (stay on the line|hold)|all (of )?our (representatives|staff|agents)|you(?:'ve| have) reached|office (hours|is (currently )?closed)|(our|the) office is (currently )?closed|after the (tone|beep)|leave (a|your) message|mailbox|not available to take your call|record your (name|message)|state your name|google voice|the (person|party|number) you (are|have) (calling|called|dialed)|call screening|this call (may|will) be recorded|for quality (and|or) training)/i;
const BOT = /(i'?m an? (ai|automated|virtual|digital)|i am an? (ai|automated|virtual|digital)|(virtual|ai|automated|digital) (assistant|receptionist|agent)|this is an automated|answering service)/i;
const HUMAN = /(who'?s calling|who is (this|calling)|can i ask who|may i ask who|what is (this|it) (about|regarding)|what'?s this (about|regarding)|(she|he)'?s (not (in|here|available)|with a patient|busy)|the doctor (is|isn'?t)|hold on|one moment|let me (check|see|transfer|get)|not interested|we'?re (good|all set)|i'?m the (office )?manager)/i;
export const automatedOnly = (said) => { const t = String(said || ""); return !!t && (BOT.test(t) || (IVR.test(t) && !HUMAN.test(t))); };

// The agent sent them to Rachel: a live transfer, or gave Rachel's number to call. (316) 248-6839 is the current
// Voice Studio line; 239-667-0151 and 347-646-7086 were the old Marblism lines (retired Nov 2026) — kept in the
// pattern below only so older call transcripts that mention them still get classified correctly.
const TO_RACHEL = /transferr?ing you (over )?to rachel|transfer you (over )?to rachel|connect(ing)? you (with|to) rachel|put(ting)? you through to rachel/i;
const RACHEL_NUM = /(239|two three nine)\D{0,8}(667|six six seven)\D{0,8}(0151|zero one five one|oh one five one)|(347|three four seven)\D{0,8}(646|six four six)\D{0,8}(7086|seven zero eight six|seven oh eight six)|(316|three one six)\D{0,8}(248|two four eight)\D{0,8}(6839|six eight three nine)|rachel'?s (number|direct line|line)/i;

// Tania, Nov 11: an email only counts when the PERSON said it on the call. Voicemail greetings read their own
// address out, website names look like addresses, and the word "at" shows up inside a spoken phone number: the
// loose test used before counted all three as a capture. This is the same detector as the end-of-cycle report,
// so WorkPilot and Clara's numbers can never disagree again. It also returns the address, so it reaches the
// email field on the WorkPilot row instead of being buried in the comment.
function emailFrom(transcript) {
  const t = transcript || [];
  const REAL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  // Tania, Nov 12: a captured address must survive these or it is noise, not a lead.
  const JUNK_LOCAL = /^(abc|test|testing|example|sample|noreply|no-reply|donotreply|email|name|yourname|info@example)$/i;
  const ok = (e) => {
    e = String(e || "").replace(/[.,;:!?)]+$/, "").toLowerCase();
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e)) return "";
    if (/\d{7,}/.test(e)) return "";                       // a phone number parsed as an address
    if (JUNK_LOCAL.test(e.split("@")[0])) return "";        // test or placeholder addresses
    if (/example\.(com|net|org)$/.test(e)) return "";
    return e;
  };
  const SPELLED = /\b[A-Za-z0-9._%+-]{2,}\s+at\s+([A-Za-z][A-Za-z0-9.-]*\.\s?[A-Za-z]{2,})\b/i;
  const GREETING = /leave a (name|message)|after the tone|you have reached|thank you for calling|currently unavailable|we have missed you|our office hours|please feel free to (visit|reach)|press \d|visit (us|the website)/i;
  for (let i = 0; i < t.length; i++) {
    if (t[i].role !== "user") continue;
    const txt = String(t[i].text || "");
    if (txt.length > 170 || GREETING.test(txt) || /www\.|https?:/i.test(txt)) continue;
    if (!t.slice(0, i).some((x) => x.role !== "user" && String(x.text || "").trim())) continue; // nothing said yet: a greeting, not an answer
    const m1 = txt.match(REAL);
    if (m1) { const e = ok(m1[0]); if (e) return e; }
    const m2 = txt.match(SPELLED);
    if (m2 && !/^\d/.test(m2[1])) { const e = ok(m2[0].replace(/\s+at\s+/i, "@").replace(/\s+/g, "")); if (e) return e; }
  }
  return "";
}

function outcome(c, said, booked, agentSaid = "", email = "") {
  const secs = c.start_time && c.end_time ? (new Date(c.end_time) - new Date(c.start_time)) / 1000 : 0;
  const end = String(c.end_reason || c.status || "");
  const t = said.toLowerCase(), all = (said + " " + (c.summary || "")).toLowerCase();
  if (booked) return "Appointment booked";
  if (DNC_RE.test(t)) return "Do not call";
  if (/voicemail/.test(end)) return "Voicemail";
  if (automatedOnly(said)) return /leave (a|your) message|mailbox|after the (tone|beep)|not available to take your call/i.test(said) ? "Voicemail" : "Automated (no human)";
  if (/no_answer|busy|failed/.test(end) && !said) return "No answer";
  // Green in WorkPilot: sent to Rachel (transfer or her number), with the email if they gave one too.
  const gaveEmail = !!email;
  if (said && TO_RACHEL.test(agentSaid)) return gaveEmail ? "Transferred to Rachel · Email captured" : "Transferred to Rachel";
  if (said && RACHEL_NUM.test(agentSaid)) return gaveEmail ? "Got Rachel's number · Email captured" : "Got Rachel's number";
  if (/call (me |us )?back|callback|call later|try (again|later)|not (in|available) (right now|today)|out of the office/.test(all)) return "Call back";
  // Interest: they asked for info, price or a demo, or said yes to it (not "not interested").
  const interested = !/not interested|no thank|no, thank|we'?re (good|all set|fine)/.test(t) && /\binterested\b|sounds (good|great|interesting)|tell me more|send (me|it|us|over)|how much|what('?s| is| are) the (price|cost|fee)|pricing|\bdemo\b|sign (me|us) up|let'?s do it|i'?d like to (know|learn|see|hear)/.test(t);
  if (gaveEmail) return interested ? "Email captured (interested)" : "Email captured";
  if (interested) return "Interested";
  const turns = (c.transcript || []).filter((x) => x.role === "user" && x.text).length;
  if (secs < 30 || turns <= 2) return "Hang up";
  return "Talked";
}

export default async () => new Response(JSON.stringify(await runWorkpilotSync()));
const subs = (o, cap = 3000) => { const f = {}; for (const [k, v] of Object.entries(o)) if (v !== "" && v != null) f[k] = { stringValue: String(v).slice(0, k === "transcript" ? 2600 : cap) }; return f; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A Firestore PATCH that retries a contention abort (HTTP 409 ABORTED), 429 and 503 -- a 409 used to be counted as "written" (see below).
async function patchDoc(url, token, fields) {
  let w;
  for (let i = 0; i < 3; i++) {
    w = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify({ fields }) });
    if (w.ok || ![409, 429, 503].includes(w.status)) return w;
    await sleep(300 * (i + 1));
  }
  return w;
}

// Never throws: any failure becomes a status blob with the real error (Voice Studio shows it).
export async function runWorkpilotSync(hours) {
  try { return await runWorkpilotSyncInner(hours); }
  catch (e) {
    const st = { at: new Date().toISOString(), ok: false, error: "sync crashed: " + String((e && e.message) || e).slice(0, 300) };
    try { await getStore({ name: "voice-studio", consistency: "strong" }).setJSON("wp-sync-status", st); } catch (e2) {}
    return st;
  }
}

// Also run on demand from Voice Studio ("Sync AI calls to WorkPilot now"), with the real error if it fails.
async function runWorkpilotSyncInner(hours) {
  const svcEmail = process.env.WORKPILOT_SYNC_CLIENT_EMAIL, svcKey = process.env.WORKPILOT_SYNC_PRIVATE_KEY, ck = process.env.CARTESIA_API_KEY;
  const s0 = getStore({ name: "voice-studio", consistency: "strong" });
  if (!svcEmail || !svcKey || !ck) { const st = { at: new Date().toISOString(), ok: false, error: (!svcEmail || !svcKey) ? "WORKPILOT_SYNC_CLIENT_EMAIL / WORKPILOT_SYNC_PRIVATE_KEY is not set on webswan-billing in Netlify" : "CARTESIA_API_KEY is missing" }; await s0.setJSON("wp-sync-status", st); return st; }
  const s = getStore({ name: "voice-studio", consistency: "strong" });
  const ids = (await s.get("agent-ids", { type: "json" }).catch(() => null)) || {};
  const done = new Set((await s.get("wp-sync-done", { type: "json" }).catch(() => null)) || []);
  const q = (await s.get("queue", { type: "json" }).catch(() => null)) || { leads: [] };
  const byPhone = new Map(); for (const l of q.leads || []) if (l.phone) byPhone.set(digits(l.phone), l);
  const bookings = (await s.get("bookings", { type: "json" }).catch(() => null)) || [];
  const since = new Date(Date.now() - (hours || 72) * 3600e3).toISOString();
  let token = null, sent = 0, errors = 0, subErrors = 0, lastErr = "";
  // Dec 7 2026: WHY a call was skipped or a write failed goes into wp-sync-status (rolling, capped), so a call that never reached WorkPilot can be explained.
  const prevSt = (await s.get("wp-sync-status", { type: "json" }).catch(() => null)) || {};
  const skipped = [], writeErrs = [], lavLog = [], perAgent = []; let lavenderQueued = 0, notReached = [];
  const nowIso = () => new Date().toISOString();
  const skip = (id, reason, label, extra) => skipped.push(Object.assign({ at: nowIso(), id: String(id), reason, agent: label }, extra || {}));
  const wErr = (id, status, body, what) => writeErrs.push({ at: nowIso(), id: String(id), status, body: String(body || "").slice(0, 200), what });
  // Tania, Nov 16: "my recorded calls are not being sent to WorkPilot consistently." Two causes:
  // (1) only each caller's ENGLISH agent was read: George's / Monica's Spanish agents (george_es, monica_es) and Alek's
  //     Spanish and Portuguese agents (alek_es, alek_pt) are separate Cartesia agents, so none of those calls ever came over;
  // (2) only the first page (100 calls) was read, so on a busy day older calls in the 72-hour look-back were skipped.
  // Now every language version of every caller is read, page by page.
  // (3) Netlify stops a scheduled function after about 30 seconds, and the "already sent" list was only saved at the very end,
  // so a busy run that timed out saved nothing and the next run hit the same wall. Now it stops itself at ~22 s and saves
  // its progress every few calls; the next run (15 min later) picks up exactly where it stopped.
  const t0 = Date.now(), outOfTime = () => Date.now() - t0 > 22000;
  let unsaved = 0; const saveDone = async () => { if (unsaved) { await s.setJSON("wp-sync-done", [...done].slice(-5000)); unsaved = 0; } };
  const runs = [];
  for (const [a, label] of AGENTS) for (const sfx of ["", "_es", "_pt"]) {
    const k = a + sfx, aid = process.env["CARTESIA_AGENT_" + k.toUpperCase()] || ids[k];
    if (aid && !runs.some((x) => x.aid === aid)) runs.push({ a, label: label + (sfx ? " (" + sfx.slice(1).toUpperCase() + ")" : ""), aid });
  }
  // Tania, Nov 17: "not all my recordings are reaching WorkPilot." The loop below always walked the SAME fixed
  // order (Rebecca, Monica, George, Alek, Jenna, Rachel), and with only ~22s per 15-minute run, a busy day's worth
  // of Rebecca/Monica calls could eat the whole budget before the loop ever reached Jenna or Rachel -- every run,
  // not just occasionally, since the order never changed. Rotate who goes first each run so no agent is perpetually
  // starved; everyone still gets covered over a handful of runs either way.
  const rotKey = "wp-sync-rotate";
  let rot = Number((await s.get(rotKey, { type: "json" }).catch(() => null)) || 0);
  if (runs.length) { rot = rot % runs.length; if (rot) runs.push(...runs.splice(0, rot)); }
  await s.setJSON(rotKey, runs.length ? (rot + 1) % runs.length : 0).catch(() => {});
  for (const { a, label, aid } of runs) {
    if (outOfTime()) { lastErr = lastErr || "stopped early to save progress; the next run continues"; notReached = runs.slice(runs.findIndex((x) => x.aid === aid)).map((x) => x.label); break; }
    let calls = [], ok = false, truncated = false;
    for (const from of [new Date(Date.now() - 3 * 3600e3).toISOString(), since]) { // newest calls first, so a busy day never cuts them off
      let after = "", pages = 0;
      do {
        const qs = new URLSearchParams({ agent_id: aid, limit: "100", expand: "transcript", start_time_gte: from });
        if (after) qs.set("starting_after", after);
        let r; try { r = await fetch(API + "/agents/calls?" + qs, { headers: { "Authorization": "Bearer " + ck, "X-API-Key": ck, "Cartesia-Version": V_READ } }); } catch (e) { lastErr = "Cartesia unreachable for " + label + ": " + String(e.message || e).slice(0, 100); break; }
        if (!r.ok) { lastErr = "Cartesia " + r.status + " for " + label; break; }
        ok = true; const seen = new Set(calls.map((x) => x.id || x.agent_call_id));
        const d = await r.json(), page = d.data || [];
        for (const x of page) if (!seen.has(x.id || x.agent_call_id)) calls.push(x);
        after = d.has_more && page.length ? (page[page.length - 1].id || page[page.length - 1].agent_call_id || "") : "";
        if (after && pages >= 4) truncated = true;
      } while (after && ++pages < 5);
    }
    perAgent.push({ agent: label, fetched: calls.length, ok, truncated });
    if (!ok) continue;
    calls.sort((x, y) => Date.parse(x.start_time || 0) - Date.parse(y.start_time || 0)); // oldest first, so the newest outcome ends up on the row
    for (const c of calls) {
      if (outOfTime()) { if (!notReached.length) notReached = ["(" + label + ": some calls not reached)"]; break; }
      const id = c.id || c.agent_call_id;
      if (!id || done.has(id)) continue;
      // Dec 7 2026: "still in progress" now also ends once a call is older than 30 minutes (max call length is 10): a finished call whose
      // status string was not in the old list (no_answer, busy, voicemail...) and had no end_time used to be skipped forever, silently.
      if (!callIsFinished(c)) { skip(id, "still in progress (status: " + String(c.status || "?") + ")", label); continue; }
      try { // nothing below may ever throw out of the sync
      const tp = c.telephony_params || {}, md = c.metadata || {};
      const inbound = a === "rachel" || a === "rebeccain";
      const other = inbound ? (tp.from || c.from) : (tp.to || c.to);
      // Dec 7 2026: test calls (Tania's own phones) and inbound calls from the forwarded business line are SYNCED now, tagged test:"true"
      // (WorkPilot shows them in its own "Test calls" section, outside the colour queues) instead of being dropped here.
      const tk = testKind({ inbound, other });
      const lead = byPhone.get(digits(other)) || {};
      const said = (c.transcript || []).filter((x) => x.role === "user" && x.text).map((x) => x.text).join(" ").trim();
      if (inbound && !said && !tk) { done.add(id); skip(id, "empty inbound ring: the caller never spoke", label); continue; }
      const agentSaid = (c.transcript || []).filter((x) => x.role !== "user" && x.text).map((x) => x.text).join(" ");
      const booked = bookings.find((b) => b.callId === id);
      const email = (booked && booked.email) || emailFrom(c.transcript);
      const out = outcome(c, said, booked, agentSaid, email);
      if (out === "Do not call") { done.add(id); const m = said.toLowerCase().match(DNC_RE); skip(id, "do-not-call phrase in what they said" + (email ? " (an email WAS captured: " + email + ")" : ""), label, { heard: m ? said.slice(Math.max(0, m.index - 40), m.index + 60) : "" }); continue; } // Tania doesn't want do-not-call leads in WorkPilot
      const start = c.start_time ? new Date(c.start_time) : new Date();
      const secs = c.start_time && c.end_time ? Math.round((new Date(c.end_time) - start) / 1000) : 0;
      const when = start.toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT";
      const site = ((String(lead.findings || "").match(/Website:\s*([^\s;]+)/) || [])[1] || "").replace(/\.$/, "");
      const comment = [
        `${tk ? "[TEST CALL] " : ""}${out} · ${label} · ${when} · ${secs}s`,
        booked ? `Booked: ${new Date(booked.start).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} PT${booked.email ? " · " + booked.email : ""}` : "",
        c.summary ? "Summary: " + String(c.summary).trim() : "",
        said ? "What they said: " + said.slice(0, 1800) : "",
        lead.findings ? "Findings: " + lead.findings : "",
        lead.campaign ? "Campaign: " + lead.campaign : "",
        `Call ID ${id} (recording in Voice Studio → Call records)`,
      ].filter(Boolean).join("\n");
      const realName = usableName(lead.name) || usableName(md.lead) || "";
      const data = {
        name: realName || (inbound ? "Unknown caller" : "Unknown — needs name"),
        decisionMakerName: realName,
        companyName: lead.business || md.business || "",
        needsInfo: realName ? "" : "true",
        phone: pretty(other),
        email,
        website: site,
        industry: inbound ? (a === "rebeccain" ? "Inbound call to Rebecca" : "Inbound call to Rachel") : (lead.campaign || md.campaign || ""),
        category: out,
        status: out,
        comment,
        telemarketerId: label,
        source: "voice-studio",
        timestamp: start.toISOString(),
        test: tk ? "true" : "",
        testKind: tk,
        lastCallOutcome: out, lastCallAt: start.toISOString(), lastCallAgent: label, lastCallId: String(id),
      };
      if (!token) token = await serviceAccountToken();
      const fsRoot = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/leads/`;
      const getDoc = async (docId) => { const g = await fetch(fsRoot + docId, { headers: { authorization: "Bearer " + token } }); if (g.status === 404) return null; if (!g.ok) throw new Error("WorkPilot lookup " + g.status + " for leads/" + docId); return await g.json(); };
      // Dec 7 2026: write the call onto the WorkPilot lead it was placed for (metadata.leadId, which alek-callbacks / the auto-dialer send), when that
      // lead exists; only otherwise fall back to the one-row-per-phone "ai-p<10 digits>" row. Tania, Nov 16: one WorkPilot row per phone number --
      // every call to the same number updates ONE row, newest outcome and color win, earlier calls stay underneath in the notes.
      const tgt = await resolveCallTarget({ metadataLeadId: md.leadId || md.lead_id, phone: other, callId: id, fetchLead: getDoc });
      const docId = tgt.docId, base = fsRoot + docId;
      let oldDoc = tgt.existing;
      if (!oldDoc) { try { const g = await fetch(base, { headers: { authorization: "Bearer " + token } }); if (g.ok) oldDoc = await g.json(); } catch (e) {} }
      const oldComment = ((((oldDoc || {}).fields) || {}).comment || {}).stringValue || "";
      const mc = mergeCallComment(comment, oldComment, id);
      let wrote = true;
      if (mc.skip) { wrote = false; } // this call is already on the row (the per-call doc below is still (re)written)
      else {
        data.comment = mc.comment;
        // A REAL lead (not an ai-* row) only ever gets the call comment, a lastCall* summary and an email it did not have: never the name / company / notes Tania typed.
        const fields = tgt.kind === "lead" ? subs(realLeadFields({ comment: mc.comment, outcome: out, whenIso: start.toISOString(), agent: label, callId: id, email, existing: oldDoc })) : subs(data);
        const mask = Object.keys(fields).map((k) => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");
        const w = await patchDoc(base + "?" + mask, token, fields);
        // Dec 7 2026: a 409 (Firestore ABORTED: another writer, e.g. WorkPilot itself, touched the row at the same moment) used to count as "written"
        // and the call was marked done without ever reaching WorkPilot. It is retried above and, if it still fails, NOT marked done so the next run retries.
        if (!w.ok) { errors++; const body = (await w.text().catch(() => "")).slice(0, 200); lastErr = "WorkPilot database " + w.status + ": " + body; wErr(id, w.status, body, "lead write leads/" + docId); continue; }
      }
      done.add(id); if (wrote) sent++; if (++unsaved >= 5) await saveDone();
      // Track 2 (Dec 3 2026), additive: a genuine per-call record, independent of the 3,000-character comment-field history, so N Voice Studio calls can always
      // be reconciled against N WorkPilot call records. Dec 7: now also carries the full two-sided transcript (the call id is the recording reference WorkPilot's
      // headset button reads). Never blocks or counts against the main sync if this write fails.
      try {
        const callDocId = String(id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 200) || ("noid" + Date.now());
        const callData = { callId: String(id), phone: pretty(other), agent: label, agentKey: a, outcome: out, startedAt: start.toISOString(), durationSeconds: String(secs), summary: c.summary ? String(c.summary).slice(0, 2000) : "", whatTheySaid: said ? said.slice(0, 2000) : "", transcript: twoSidedTranscript(c.transcript), email, leadDocId: docId, matchedFromMetadata: tgt.fromMetadata ? "true" : "", test: tk ? "true" : "", testKind: tk };
        const cw = await patchDoc(`${fsRoot}${docId}/calls/${callDocId}`, token, subs(callData, 2000));
        if (!cw.ok) { subErrors++; wErr(id, cw.status, await cw.text().catch(() => ""), "call doc leads/" + docId + "/calls"); }
      } catch (e) { subErrors++; wErr(id, 0, String(e.message || e), "call doc"); }
      // Dec 7 2026, lavender automation: an email captured on a call that resolved to an existing WorkPilot lead queues the `lavender` tag (the same
      // queue the light-grey flow uses); WorkPilot turns the lead lavender and hands it to Sebastien/Eva for a DRAFT, exactly like the manual button.
      // Nothing is emailed. Switch off with LAVENDER_AUTOMATION_ENABLED in netlify/lib/wp-sync-helpers.mjs.
      if (wrote && isEmailOutcome(out)) {
        try {
          const dec = lavenderDecision({ outcome: out, resolvedKind: tgt.kind, fromMetadata: tgt.fromMetadata, email, isTest: !!tk, existing: oldDoc });
          if (!dec.queue) lavLog.push({ at: nowIso(), id: String(id), docId, reason: dec.why });
          else {
            const { queueSebastienAction } = await import("../lib/team.mjs");
            const qr = await queueSebastienAction("comment", { leadId: docId, tag: "lavender", email, text: `Email captured on ${label}'s call (${when}): ${email}. Lavender: hand to Sebastien/Eva for a draft (nothing is sent). (Call ID ${id})` });
            if (qr && qr.ok) { lavenderQueued++; lavLog.push({ at: nowIso(), id: String(id), docId, reason: "queued", status: "ok" }); await patchDoc(base + "?updateMask.fieldPaths=lavenderQueuedAt", token, { lavenderQueuedAt: { stringValue: nowIso() } }).catch(() => {}); }
            else lavLog.push({ at: nowIso(), id: String(id), docId, reason: "not queued: " + String((qr && qr.error) || "unknown").slice(0, 160) });
          }
        } catch (e) { lavLog.push({ at: nowIso(), id: String(id), docId, reason: "lavender error: " + String(e.message || e).slice(0, 160) }); }
      }
      } catch (e) { errors++; lastErr = String(e.message || e).slice(0, 200); wErr(id, 0, lastErr, "sync of one call"); }
    }
  }
  await s.setJSON("wp-sync-done", [...done].slice(-5000));
  const st = { at: new Date().toISOString(), ok: !errors, sent, errors, callHistoryErrors: subErrors, error: lastErr, keyHint: "service-account: " + svcEmail,
    // Dec 7 2026: why calls were skipped / writes failed (rolling, newest last, capped), what each agent's fetch returned, which agents this run did not reach.
    skipped: mergeLog(prevSt.skipped, skipped, 40), writeErrors: mergeLog(prevSt.writeErrors, writeErrs, 20), lavenderQueued, lavender: mergeLog(prevSt.lavender, lavLog, 20), perAgent, notReached };
  await s.setJSON("wp-sync-status", st);
  return st;
}

// Tania, Nov 16: leads she sent from Lead Prospector to WorkPilot in the last `hours` hours, read straight from WorkPilot's
// database (same sign-in the AI-call sync uses), so Voice Studio can queue them without her re-sending anything.
export async function recentProspectorLeads(hours = 12) {
  const token = await serviceAccountToken();
  const q = { structuredQuery: { from: [{ collectionId: "leads" }], where: { fieldFilter: { field: { fieldPath: "source" }, op: "IN", value: { arrayValue: { values: [{ stringValue: "prospector" }, { stringValue: "lead-prospector" }] } } } }, limit: 1000 } };
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents:runQuery`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify(q) });
  const d = await r.json().catch(() => []);
  if (!r.ok || !Array.isArray(d)) throw new Error("WorkPilot database " + r.status);
  const since = Date.now() - hours * 3600e3;
  return d.filter((x) => x.document).map((x) => { const f = x.document.fields || {}; const g = (k) => (f[k] && (f[k].stringValue || f[k].integerValue)) || "";
    return { id: x.document.name.split("/").pop(), name: g("decisionMakerName") || g("name"), business: g("companyName") || g("name"), phone: g("phone"), email: g("email"), website: g("website"), industry: g("industry"), comment: g("comment"), social: g("social"), timestamp: g("timestamp") || x.document.createTime }; })
    .filter((l) => Date.parse(l.timestamp || 0) >= since);
}
