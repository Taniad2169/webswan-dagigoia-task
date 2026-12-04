// v3 (Nov 18): needs WORKPILOT_SYNC_CLIENT_EMAIL + WORKPILOT_SYNC_PRIVATE_KEY on webswan-billing (dedicated GCP service account, not the Firebase web key).
// AI calls -> WorkPilot: every 15 minutes, every finished call by Mariska, Monica, George, Alek (outbound)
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

// Tania, Nov 16: no more all-night runs (Netlify credits). Weekdays 6am-4pm Pacific (14-23 UTC); each run looks back 72 hours,
// so calls after the last run (evenings, Friday) still reach WorkPilot the next weekday morning.
export const config = { schedule: "*/15 14-23 * * 1-5" };
const API = "https://api.cartesia.ai";
const V_READ = process.env.CARTESIA_READ_VERSION || "2026-08-14";
const PROJECT = process.env.WORKPILOT_FIREBASE_PROJECT || "webswan-marketing";
// Nov 16: Jenna was missing here, so her calls never reached WorkPilot even though WorkPilot can send her leads.
const AGENTS = [["rebecca", "Mariska Verna"], ["rebeccain", "Mariska Verna (inbound)"], ["monica", "Monica"], ["george", "George"], ["alek", "Alek"], ["jenna", "Jenna"], ["rachel", "Rachel"], ["rachelout", "Rachel (follow-up)"]];
const digits = (p) => String(p || "").replace(/\D/g, "").slice(-10);
// Tania's own phones: test calls to these never go to WorkPilot.
const TEST_PHONES = new Set(["4156189200", "4158770687", "5166100203"]);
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
  if (/don'?t call|do not call|remove (me|us|our)|take (me|us) off|stop calling/.test(t)) return "Do not call";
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

// Also run on demand from Voice Studio ("Sync AI calls to WorkPilot now"), with the real error if it fails.
export async function runWorkpilotSync(hours) {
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
    if (outOfTime()) { lastErr = lastErr || "stopped early to save progress; the next run continues"; break; }
    let calls = [], ok = false;
    for (const from of [new Date(Date.now() - 3 * 3600e3).toISOString(), since]) { // newest calls first, so a busy day never cuts them off
      let after = "", pages = 0;
      do {
        const qs = new URLSearchParams({ agent_id: aid, limit: "100", expand: "transcript", start_time_gte: from });
        if (after) qs.set("starting_after", after);
        const r = await fetch(API + "/agents/calls?" + qs, { headers: { "Authorization": "Bearer " + ck, "X-API-Key": ck, "Cartesia-Version": V_READ } });
        if (!r.ok) { lastErr = "Cartesia " + r.status + " for " + label; break; }
        ok = true; const seen = new Set(calls.map((x) => x.id || x.agent_call_id));
        const d = await r.json(), page = d.data || [];
        for (const x of page) if (!seen.has(x.id || x.agent_call_id)) calls.push(x);
        after = d.has_more && page.length ? (page[page.length - 1].id || page[page.length - 1].agent_call_id || "") : "";
      } while (after && ++pages < 5);
    }
    if (!ok) continue;
    calls.sort((x, y) => Date.parse(x.start_time || 0) - Date.parse(y.start_time || 0)); // oldest first, so the newest outcome ends up on the row
    for (const c of calls) {
      if (outOfTime()) break;
      const id = c.id || c.agent_call_id;
      if (!id || done.has(id)) continue;
      if (!c.end_time && !/ended|completed|failed/i.test(String(c.status || ""))) continue; // still in progress
      const tp = c.telephony_params || {}, md = c.metadata || {};
      const inbound = a === "rachel" || a === "rebeccain";
      const other = inbound ? (tp.from || c.from) : (tp.to || c.to);
      if (TEST_PHONES.has(digits(other))) { done.add(id); continue; } // Tania's test call
      const lead = byPhone.get(digits(other)) || {};
      const said = (c.transcript || []).filter((x) => x.role === "user" && x.text).map((x) => x.text).join(" ").trim();
      if (inbound && !said) { done.add(id); continue; } // empty inbound ring
      const agentSaid = (c.transcript || []).filter((x) => x.role !== "user" && x.text).map((x) => x.text).join(" ");
      const booked = bookings.find((b) => b.callId === id);
      const email = (booked && booked.email) || emailFrom(c.transcript);
      const out = outcome(c, said, booked, agentSaid, email);
      if (out === "Do not call") { done.add(id); continue; } // Tania doesn't want do-not-call leads in WorkPilot
      const start = c.start_time ? new Date(c.start_time) : new Date();
      const secs = c.start_time && c.end_time ? Math.round((new Date(c.end_time) - start) / 1000) : 0;
      const when = start.toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT";
      const site = ((String(lead.findings || "").match(/Website:\s*([^\s;]+)/) || [])[1] || "").replace(/\.$/, "");
      const comment = [
        `${out} · ${label} · ${when} · ${secs}s`,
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
        industry: inbound ? (a === "rebeccain" ? "Inbound call to Mariska" : "Inbound call to Rachel") : (lead.campaign || md.campaign || ""),
        category: out,
        status: out,
        comment,
        telemarketerId: label,
        source: "voice-studio",
        timestamp: start.toISOString(),
      };
      const fields = {};
      for (const [k, v] of Object.entries(data)) if (v !== "" && v != null) fields[k] = { stringValue: String(v).slice(0, 3000) };
      try {
        if (!token) token = await serviceAccountToken();
        // Tania, Nov 16: one WorkPilot row per phone number. Each call used to create its own row ("ai-<call id>"), so a
        // practice called twice showed up 2-3 times in different colors. Now every call to the same number updates ONE row
        // ("ai-p<10 digits>"): the newest outcome and color win, and earlier calls stay underneath in the notes.
        const d10 = digits(other);
        const docId = d10.length === 10 ? "ai-p" + d10 : "ai-" + String(id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 100);
        const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/leads/${docId}`;
        let oldComment = "";
        try { const g = await fetch(base, { headers: { authorization: "Bearer " + token } }); if (g.ok) { const doc = await g.json(); oldComment = ((doc.fields || {}).comment || {}).stringValue || ""; } } catch (e) {}
        if (oldComment && !oldComment.includes("Call ID " + id)) fields.comment = { stringValue: (comment + "\n\n—— Earlier call(s) to this number ——\n" + oldComment).slice(0, 3000) };
        else if (oldComment) { done.add(id); continue; } // this call is already on the row
        const mask = Object.keys(fields).map((k) => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");
        const w = await fetch(base + "?" + mask, { method: "PATCH", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify({ fields }) });
        if (w.ok || w.status === 409) {
          done.add(id); sent++; if (++unsaved >= 5) await saveDone();
          // Track 2 (Dec 3 2026), additive: a genuine per-call record, independent of the 3,000-character
          // comment-field history above, so N Voice Studio calls can always be reconciled against N WorkPilot
          // call records even after the comment field truncates (CEO's correction, Dec 3). Never blocks or
          // counts against the main sync if this one write fails -- the existing "Their notes" box above is
          // untouched either way, this is purely additive.
          try {
            const callDocId = String(id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 200) || ("noid" + Date.now());
            const callData = { callId: String(id), phone: pretty(other), agent: label, outcome: out, startedAt: start.toISOString(), durationSeconds: String(secs), summary: c.summary ? String(c.summary).slice(0, 2000) : "", whatTheySaid: said ? said.slice(0, 2000) : "", email, leadDocId: docId };
            const callFields = {};
            for (const [k, v] of Object.entries(callData)) if (v !== "" && v != null) callFields[k] = { stringValue: String(v).slice(0, 2000) };
            const callUrl = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/leads/${docId}/calls/${callDocId}`;
            const cw = await fetch(callUrl, { method: "PATCH", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify({ fields: callFields }) });
            if (!cw.ok && cw.status !== 409) { subErrors++; }
          } catch (e) { subErrors++; }
        } else { errors++; lastErr = "WorkPilot database " + w.status + ": " + (await w.text().catch(() => "")).slice(0, 200); }
      } catch (e) { errors++; lastErr = String(e.message || e).slice(0, 200); }
    }
  }
  await s.setJSON("wp-sync-done", [...done].slice(-5000));
  const st = { at: new Date().toISOString(), ok: !errors, sent, errors, callHistoryErrors: subErrors, error: lastErr, keyHint: "service-account: " + svcEmail };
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
