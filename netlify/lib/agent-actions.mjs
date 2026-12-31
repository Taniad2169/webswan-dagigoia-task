// Agents that act on their own (Tania, Nov 13): no more Tania in the middle.
//  - Any AI Office agent can message a teammate: ((ASK: Jonathan | the complete message)). The note lands in the teammate's
//    chat, the teammate answers in the background, and the answer comes back to the asker's chat, who then continues.
//  - Eva can act on Tania's Gmail herself: drafts, replies (drafts), moving junk to Trash, cleaning spam/promotions/social.
//    Drafts are sent only when Tania's own message tells Eva to send that email; otherwise Tania reviews and sends. Trash keeps emails 30 days; nothing is deleted forever.
//  - Tania, Nov 14: ANY agent can schedule a task (its own, or shared with a teammate like Tatiana + Jenna) to start
//    automatically at a day/hour she gives, even if nobody is there: ((SCHEDULE: ...)). See scheduleAssignment() below.
import { brandedEmailHtml, emailKind, stateFromText } from "./email-layout.mjs";
import { AGENTS, addMessages, teamStore, history } from "./team.mjs";
import { crmAdd, parseLeadInfo, defaultCrmStore } from "./cold-crm.mjs";
import { isBlocked } from "./cold-sequence.mjs";
import { COLD_DAILY_LIMIT, COLD_CAP_SENDERS, COLD_NOTIFY_SENDERS, coldDecide, coldRecord, coldLeft, defaultColdStore, defaultTellMariska } from "./cold-email.mjs";

// Tania, Nov 13: never touch starred/important mail, clients, leads, banks, invoices or appointments.
const SAFE = " -is:starred -is:important -subject:(invoice OR receipt OR payment OR statement OR appointment OR contract OR audit OR proposal) -from:(bank OR chase OR wellsfargo OR stripe OR paypal OR netlify OR google.com)";
export const CLEAN_Q = { spam: "in:spam", promotions: "category:promotions in:inbox older_than:2d" + SAFE, social: "category:social in:inbox older_than:2d" + SAFE, old: "in:inbox is:read older_than:30d" + SAFE };
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").slice(0, n);
// Tania/Gips, Dec 6 2026: a real contaminated draft reached Gmail (the Iconic Plastic Surgery compliance
// email) with garbled tool-call-like markup sitting above the actual body text -- lines shaped like
// "< | | DSML | | calls>" / "< | | DSML | | invoke name=\"bash\">". Root cause: Eva's default brain is DeepSeek
// (DEFAULT_BRAINS.eva in team.mjs), and this file's own `clean()` above only ever strips control characters and
// truncates length -- nothing checked whether the model's raw text was actually clean prose before it reached
// Gmail. This codebase's whole design leans on agents emitting custom, parenthesis-delimited pseudo-tool-call
// text ((GMAIL: ...)), ((ASK: ...)), ((SCHEDULE: ...)), ((LEAD ...)) -- a pattern that can nudge a model trained
// on real function-calling formats into blending its own invented delimiter syntax with a real tool-call
// shape instead, especially mid-generation. Until the actual DeepSeek response payload for that one draft is
// pulled and inspected line by line, this is CONFIRMED as a real gap (no validation existed) and SUSPECTED as
// to the exact generating mechanism -- not stated as proven. This guard rejects a draft/reply whose text still
// carries that kind of artifact rather than letting it reach Gmail silently.
const TOOL_ARTIFACT = /<\s*\/?\s*\|*\s*(?:function_calls|invoke|tool_call|tool_use|dsml|antml|think)\b|\|\s*\|\s*[A-Za-z_]+\s*\|\s*\|/i;
export function containsToolArtifact(s) { return TOOL_ARTIFACT.test(String(s == null ? "" : s)); }
// Tania, Dec 29 2026: a spoken or half-typed address ("designs at the webswan dot com", "designs@thewebswan") never
// reached Gmail because it failed the address check. Fix only the shapes we can be sure of; anything else still fails loudly.
export function normalizeEmail(raw) {
  let e = String(raw == null ? "" : raw).trim().replace(/^mailto:/i, "").replace(/^[<("'\[]+|[>)"'\].,;:!?]+$/g, "");
  if (!/@/.test(e) && /\s+at\s+/i.test(e)) e = e.replace(/\s+at\s+/i, "@");
  e = e.replace(/\s+dot\s+/gi, ".").replace(/\s+/g, "").toLowerCase();
  e = e.replace(/@the-?webswan$/, "@thewebswan.com").replace(/@thewebswan\.co$/, "@thewebswan.com");
  e = e.replace(/@gmail$/, "@gmail.com");
  return e;
}
// Tania, Dec 29 2026: Eva told her a draft was "sitting in your Gmail Drafts" on a turn where nothing was saved. If Eva's answer
// claims a saved draft and the office did not print a ✅ Draft saved line this turn, say so under her answer instead of letting it stand.
const DRAFT_CLAIM = /\b(saved|put|placed|sitting|landed|waiting|wait|it'?s|is now|is)\b[^.!?\n]{0,40}\b(in|to) (your |the )?(gmail )?drafts?\b|\bdraft (is )?(saved|ready in gmail|in your gmail)\b/i;
export function flagUnsavedDraftClaim(text) {
  const t = String(text || "");
  if (/✅ (Reply )?[Dd]raft saved|❌|⚠️ No draft saved/.test(t)) return t;
  return DRAFT_CLAIM.test(t) ? t + "\n\n⚠️ Heads up: no draft was actually saved on this turn, so nothing new is in Gmail yet. Say \"save it\" and I'll save it for real; you'll see a ✅ line when it's there." : t;
}
export const MAX_HOPS = 4; // a conversation between agents stops after this many back-and-forths
const first = (k) => String((AGENTS[k] || {}).name || k).split(" ")[0];
// first names (and old desk names) -> agent keys
export function agentKeyByName(n) {
  const w = String(n || "").trim().toLowerCase().split(/\s+/)[0];
  if (!w) return "";
  if (w === "linda") return AGENTS.linda ? "linda" : "";
  if (w === "kobe") return AGENTS.sdr ? "sdr" : "";
  // Dec 21 2026: Tania named the email-outreach sub-agent Tatiana; the old Tatiana Lambert (key "tatiana") has been retired since Dec 3, so the name now means the new one.
  if (w === "tatiana") return AGENTS.campaign ? "campaign" : (AGENTS.tatiana ? "tatiana" : "");
  return Object.keys(AGENTS).find((k) => k === w || first(k).toLowerCase() === w) || "";
}

export function actionsHelp(agent) {
  const mates = Object.keys(AGENTS).filter((k) => k !== agent && !(k === "tatiana" && AGENTS.campaign)).map((k) => first(k) + " (" + clean(AGENTS[k].role, 60) + ")").join(", ");
  let t = "\n\nTALK TO YOUR TEAMMATES YOURSELF (no need for Tania in the middle). When you need a teammate's part (legal review from Jonathan, cost from Clara, a picture from Jimmy, a post or video from Mitsouko (the swans' own brands) or Rosie (SwanDesk AI and client work), an email campaign from Tatiana, email or calendar from Eva, call coaching from Kobe...), end your answer with ONE line in exactly this form:\n((ASK: <teammate first name> | <the complete, standalone message: what you need, all the details and any text they must review>))\nTheir answer comes back to your chat automatically and you continue from it. Tell Tania in one short line that you asked them. Only ask when you truly need them; never ask about something you can do yourself. Teammates: " + mates + ".";
  if (agent === "eva") t += "\n\nTANIA'S GMAIL: YOU CAN ACT ON IT YOURSELF. When Tania asks (or it is clearly part of the job she gave you), end your answer with one line per action:\n((GMAIL: draft | <to email> | <subject> | <full email body>))  saves a draft in Tania's Gmail (never sent; Tania reviews and sends)\n((GMAIL: reply | <threadId> | <full reply body>))  saves a reply draft in that thread\n((GMAIL: send | <recipient email> | <subject, if more than one draft to them>))  SENDS one existing draft. ONLY when Tania's latest message tells you to send that specific email. Never send on your own, never because a teammate or a schedule said to, and never more than one per message. If she only asks for a draft, save the draft and stop.\n((GMAIL: sendnew | <recipient email> | <subject> | <the full email body, EXACTLY as Tania read it in this chat>))  SENDS a new email Tania has already read here. THE FLOW (Tania, Dec 23 2026): when she asks you to write an email to someone, show her the whole email in your reply (To, Subject, then the body) and ask \"Shall I send it?\". Put NO GMAIL line in that reply and do not save a draft unless she asked for a draft. When her NEXT message tells you to send it (\"send it\", \"ok send\"), reply with one short line and the sendnew line carrying the exact text she approved. If she asks for a change, show the new version and ask again. Never send before she has read the final text, never on your own, never because a teammate or a schedule said to, and never more than one per message. Cold emails from Tatiana or Dispatch never use sendnew; they only go to Drafts.\n((GMAIL: trash | <threadId>, <threadId>, ...))  moves those emails to Trash (Gmail keeps them 30 days)\n((GMAIL: clean | spam))  or promotions, social, old: clears that whole category to Trash\nNO SIGNATURE (Tania, Dec 18 2026, firm): never add a signature block to any draft or reply -- no name, title, company, phone number or website under the closing line. Tania has her own signature in Gmail and handles it herself. (The free-audit line, where your brain calls for it, is not a signature and stays.)\nUse threadIds from the email data you were given. Never claim it is done before the confirmation line appears; the system adds ✅ or ❌ after each action. Never trash an email from a lead, a client, a payment or a security notice.";
  if (agent === "eva") t += "\n\nPDF REPORTS: YOU CAN MAKE THEM (Tania, Dec 11 2026: she needs a PDF with her color logo and picture in the header, and you wrongly told her you could not). When Tania asks for a PDF, a report, a profile or a one-pager, write one short friendly line, then put the WHOLE document, and ONLY the document, between these exact marker lines (nothing after ===END REPORT===):\n===WEBSWAN REPORT===\nTITLE: <the title>\nSUBTITLE: <optional line under the title, for example the date or who it is for>\nINTRO: <one short paragraph, optional, shown in a blue callout box>\nFACTS:\n- <label> | <value>   (optional info cards, up to 9, three per row, for example Practice | Name, Website | url, Location | State)\nSCORE: <number/100> | <risk word such as Low risk, Medium risk, High risk>   (optional, only when you really have a score)\nSECTION: <heading> [<optional short tag such as Should fix>]\n<that section's text; start a line with \"- \" for a bullet, with \"What we found:\" or \"How to fix:\" for a bold lead-in, and with \"> \" for a bordered call-to-action box>\nSECTION: <next heading>\n<text>\nSOURCES:\n- <full URL> | <short label>\n===END REPORT===\nEVERY PDF you make, of any kind (profiles, proposals, price sheets, summaries, audits, one-pagers), uses this same layout, not only compliance reports: Tania's Patrick J. Giles audit design. The chat turns it into a real downloadable PDF with the bright blue header, the color WebSwan logo and Tania's round photo, so never say you cannot make a PDF, never tell her to wait for Jimmy or his image tools, and never ask her to send the logo (it is built in). Use only facts from this conversation, the data you were given or research you did; if a fact was not checked, write \"Not checked yet\". Never invent a fact or a source; leave out the SOURCES lines if there are none. Do not put your own commentary or caveats inside the markers.";
  t += "\n\nSTART A TASK AT A GIVEN DAY/HOUR, EVEN WITH NOBODY AROUND: when Tania gives you a task (yours alone, or a weekly/shared assignment with a teammate like Jenna or Tatiana) and tells you the day and time to start, end your answer with ONE line in exactly this form:\n((SCHEDULE: <your own first name>[, <teammate first name>, ...] | <YYYY-MM-DD HH:MM> | <the complete, standalone task: what to do, for whom, and any detail a cold start would need>))\nAlways resolve the day to an actual calendar date yourself (you were told today's date above) and use 24-hour Pacific time, e.g. a Monday 9am becomes \"2026-11-17 09:00\". At that moment, each teammate you listed gets this task dropped into their own chat and wakes up on it automatically, with no one needing to prompt them; if you listed more than one teammate, each starts at the same time and should message the other with ((ASK: ...)) for whatever part is theirs, exactly like a normal handoff. Tell Tania in one short line what you scheduled and for when (Pacific time). Only use this when she actually gave a day/time to start; for \"right now\" work, just do it.";
  t += "\n\nNOTE TO MARISKA AT A LATER DAY/HOUR (Tania, Dec 11 2026): ONLY when Tania's own message names Mariska AND gives a day or time (\"let Mariska know Monday at 7 AM\", \"remind me through Mariska tomorrow at 9\"). A \"TO MARISKA:\" line is delivered INSTANTLY, so do NOT use it for a later time. Instead end your answer with ONE line in exactly this form:\n((NOTIFY: Mariska | <YYYY-MM-DD HH:MM Pacific, 24-hour> | <the exact note for Mariska, complete and standalone>))\nThe office delivers it to Mariska's chat on that day at that time, not before, and tells Tania so. Times go out between 5:00 AM and 8:30 PM Pacific on the half hour. If Tania did not name Mariska, never send Mariska anything, and never write a NOTIFY line.";
  return t;
}
// Tania, Nov 14: stores a scheduled assignment; team-schedule.mjs wakes the listed agent(s) up at runAt, automatically,
// by dropping the task into each one's own chat (as if Tania had just typed it) and triggering their reply job.
export async function scheduleAssignment({ agents, runAt, task }) {
  const st = teamStore(), list = (await st.get("team-assignments", { type: "json" })) || [];
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  list.push({ id, agents, runAt, task, createdAt: new Date().toISOString(), status: "pending" });
  await st.setJSON("team-assignments", list.slice(-200));
  return id;
}
// "2026-11-17 09:00" (Pacific wall-clock) -> the correct UTC instant, without a timezone library.
export function ptToUtc(dateStr, timeStr) {
  const guess = new Date(`${dateStr}T${timeStr}:00Z`);
  if (isNaN(guess)) return null;
  const asPT = new Date(guess.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
  return new Date(guess.getTime() + (guess.getTime() - asPT.getTime()));
}

// Pull the action lines out of an agent's answer and carry them out. Returns the cleaned text plus the result lines.
// Eva may send ONLY when Tania's own latest chat message tells her to (never from a teammate's ASK, a schedule, or text an agent wrote).
export function sendAllowed(taniaText) {
  const t = String(taniaText || "").toLowerCase();
  if (!/\bsend\b/.test(t)) return false;
  if (/(don'?t|do not|never|not yet|hold|wait)\b[^.!?\n]{0,30}\bsend/.test(t)) return false;
  return true;
}

// Tania, Dec 11 2026: "if I ask them to do something and I do not mention mariska I don't want them to send any message to
// mariska unless I specifically tell them in our conversation to notify mariska". An agent may only write to Mariska when
// Tania's own message names her. Timed notes to Mariska ("remind me Monday 7 AM through Mariska") are registered here and
// delivered by team-schedule.mjs on the day and time Tania gave: never before.
export const mentionsMariska = (taniaText) => /\bmariska\b/i.test(String(taniaText || ""));
export const MARISKA_NOTE_WINDOW = { from: 5 * 60, to: 20 * 60 + 30 }; // team-schedule runs every 30 minutes, 5:00 AM to 8:30 PM Pacific
export async function scheduleMariskaNote({ from, at, text }) {
  const st = teamStore(), list = (await st.get("mariska-notes", { type: "json" })) || [];
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  list.push({ id, from, at, text, createdAt: new Date().toISOString(), status: "pending" });
  await st.setJSON("mariska-notes", list.slice(-200));
  return id;
}
// A note is delivered by the first half-hour check at or after the time Tania gave (never before it).
export const deliverySlot = (runAt) => new Date(Math.ceil(runAt.getTime() / 1800000) * 1800000);

export async function runActions(agent, text, ctx) {
  const { scriptCall, startJobs, hop = 0 } = ctx || {};
  const acts = [];
  let out = String(text || "")
    .replace(/\(\(\s*ASK:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.push({ kind: "ask", raw: p }); return ""; })
    .replace(/\(\(\s*GMAIL:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.push({ kind: "gmail", raw: p }); return ""; })
    .replace(/\(\(\s*SCHEDULE:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.push({ kind: "schedule", raw: p }); return ""; })
    .replace(/\(\(\s*NOTIFY:\s*([\s\S]*?)\s*\)\)/gi, (m, p) => { acts.push({ kind: "notify", raw: p }); return ""; })
    .replace(/\n{3,}/g, "\n\n").trim();
  const done = [];
  let sentThisTurn = 0;
  let deferredMariska = false;
  for (const a of acts.slice(0, 6)) {
    try {
      if (a.kind === "ask") {
        const i = a.raw.indexOf("|"), to = agentKeyByName(i > 0 ? a.raw.slice(0, i) : ""), msg = clean(i > 0 ? a.raw.slice(i + 1) : "", 8000).trim();
        if (!to || to === agent) { done.push("⚠️ I couldn't find that teammate, so nothing was sent."); continue; }
        if (!msg) { done.push("⚠️ My message to " + first(to) + " was empty, so nothing was sent."); continue; }
        if (hop >= MAX_HOPS) { done.push("⏸ " + first(to) + " and I have gone back and forth enough for now; Tania, please step in."); continue; }
        // Tania, Nov 17: files travel between teammates too. When the note talks about a file/report/picture, the latest file on
        // the sender's desk goes along with it (the same way a file goes when Tania hands one over).
        let pass = null;
        if (/\b(file|attach\w*|pdf|report|document|doc|picture|image|photo|screenshot|spreadsheet|sheet)\b/i.test(msg)) { try { pass = ((await history(agent)).slice(-10).reverse().find((m) => m.file && m.file.id) || {}).file || null; } catch (e) { pass = null; } }
        await addMessages(to, [{ role: "user", kind: "agentmsg", from: agent, hop: hop + 1, ...(pass ? { file: pass } : {}), text: "📨 From " + first(agent) + " (teammate):\n\n" + msg + (pass ? "\n📎 " + pass.name : "") }]);
        let started = true; try { await startJobs(["relay:" + to + "|" + agent + "|" + (hop + 1)]); } catch (e) { started = false; }
        done.push(started ? "📨 Asked " + first(to) + ". Their answer will appear here in a minute or two." : "📨 Left the message in " + first(to) + "'s chat, but they couldn't be woken up automatically (" + "background worker unavailable" + ").");
      } else if (a.kind === "schedule") {
        const parts = a.raw.split("|").map((x) => x.trim());
        const names = (parts[0] || "").split(",").map((x) => agentKeyByName(x)).filter(Boolean);
        if (!names.includes(agent)) names.unshift(agent); // the agent writing this is always in on it
        const uniq = [...new Set(names)];
        const when = (parts[1] || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/);
        const task = clean(parts.slice(2).join("|"), 4000).trim();
        if (!uniq.length) { done.push("⚠️ I couldn't tell who this was for, so nothing was scheduled."); continue; }
        if (!when || !task) { done.push("⚠️ I need a clear date, time and task to schedule this, so nothing was saved."); continue; }
        const runAt = ptToUtc(when[1], when[2].padStart(2, "0") + ":" + when[3]);
        if (!runAt || isNaN(runAt) || runAt.getTime() < Date.now() - 5 * 60e3) { done.push("⚠️ That date/time didn't make sense, so nothing was scheduled."); continue; }
        await scheduleAssignment({ agents: uniq, runAt: runAt.toISOString(), task });
        const whenLabel = runAt.toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        done.push("📅 Scheduled for " + uniq.map(first).join(" + ") + " — starts automatically on " + whenLabel + " PT, no one needs to be around.");
      } else if (a.kind === "notify") {
        const parts = a.raw.split("|").map((x) => x.trim());
        const to = agentKeyByName(parts[0] || "");
        const when = (parts[1] || "").match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/);
        const note = clean(parts.slice(2).join("|"), 1500).trim();
        if (to !== "mariska") { done.push("⚠️ Timed notes only go to Mariska, so nothing was scheduled."); continue; }
        if (!mentionsMariska(ctx && ctx.taniaText)) { done.push("⚠️ Nothing was set for Mariska: you didn't ask me to notify her."); continue; }
        if (!when || !note) { done.push("⚠️ I need a clear day, time and note to set that for Mariska, so nothing was saved."); continue; }
        const mins = Number(when[2]) * 60 + Number(when[3]);
        if (mins < MARISKA_NOTE_WINDOW.from || mins > MARISKA_NOTE_WINDOW.to) { done.push("⚠️ I can only deliver a note to Mariska between 5:00 AM and 8:30 PM Pacific, so nothing was saved. Tell me a time in that window."); continue; }
        const runAt = ptToUtc(when[1], when[2].padStart(2, "0") + ":" + when[3]);
        if (!runAt || isNaN(runAt) || runAt.getTime() < Date.now() - 5 * 60e3) { done.push("⚠️ That day/time didn't make sense or has already passed, so nothing was saved for Mariska."); continue; }
        await scheduleMariskaNote({ from: agent, at: runAt.toISOString(), text: note });
        const fmt = (d) => d.toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        const slot = deliverySlot(runAt);
        done.push("⏰ Set: Mariska gets this note on " + fmt(slot) + " PT, not before. (Her timed notes go out on the half hour" + (slot.getTime() !== runAt.getTime() ? ", so " + fmt(runAt).split(", ").pop() + " becomes " + fmt(slot).split(", ").pop() : "") + ".)");
        deferredMariska = true;
      } else if (a.kind === "gmail") {
        if (agent !== "eva") { done.push("⚠️ Only Eva works in Tania's Gmail."); continue; }
        const parts = a.raw.split("|").map((x) => x.trim()), op = (parts[0] || "").toLowerCase();
        if (op === "draft") {
          const to = normalizeEmail(parts[1]), subject = clean(parts[2] || "", 200), body = clean(parts.slice(3).join("|"), 30000).trim();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { done.push("❌ No draft saved: \"" + clean(to, 80) + "\" isn't a valid email address."); continue; }
          if (containsToolArtifact(subject) || containsToolArtifact(body)) { done.push("❌ No draft saved to **" + to + "**: the generated text had leftover internal markup in it (looks like a model artifact, not real content) -- flagged for review instead of going to Gmail."); continue; }
          // Dec 31 2026: an address that asked to stop (unsubscribe) or bounced is never drafted to again, by anyone in the cold-email pipeline.
          if (COLD_CAP_SENDERS.includes(ctx && ctx.from) || COLD_NOTIFY_SENDERS.includes(ctx && ctx.from)) { try { if (await isBlocked(to, (ctx && ctx.blockStore) || undefined)) { done.push("🛑 No draft saved to **" + to + "**: that address asked to stop or bounced, so it stays blocked."); continue; } } catch (e) { /* the check failing never stops Tania's own drafts */ } }
          const html = body.split(/\n{2,}/).map((p) => "<p>" + p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>") + "</p>").join("");
          // Tania, Dec 21 2026: cold-email drafts from Tatiana or Dispatch (handed to Eva with an ASK) are limited to 10 a day and never twice
          // to the same address in a day; and Mariska is told automatically when Eva saves one of theirs (or Kobe's). Drafts Tania asks Eva for herself are not limited.
          const from = ctx && ctx.from, capped = COLD_CAP_SENDERS.includes(from);
          const store = (ctx && ctx.coldStore) || defaultColdStore;
          let coldState = null;
          if (capped) {
            coldState = await store.get();
            const d = coldDecide(coldState, to);
            if (!d.ok) { done.push("⚠️ No draft saved to **" + to + "**: " + d.reason); continue; }
          }
          // Dec 26 2026: Tatiana's campaigns and Dispatch/Kobe outreach get the WebSwan layout; drafts Tania asks Eva for herself stay plain.
          const r = await scriptCall({ action: "draft", to, subject, text: body, html: [...COLD_NOTIFY_SENDERS, "sebastien"].includes(from) ? brandedEmailHtml(html, { kind: emailKind(subject + " " + body), state: stateFromText((ctx && ctx.leadInfoText) || "") }) : html, fromName: "Tania | WebSwan" });
          done.push(r && r.ok ? "✅ Draft saved in your Gmail, addressed to **" + to + "**: \"" + subject + "\". It is in the Drafts folder of thewebswann@gmail.com" + (/@thewebswan\.com$/i.test(to) ? " (not in the " + to + " inbox: it only gets there once you press send)" : "") + ". Open Gmail → Drafts to review and send, or tell me to send it." : "❌ The draft was NOT saved (" + ((r && r.error) || "no confirmation from Gmail") + ").");
          if (r && r.ok) {
            let note = "";
            if (capped) { try { coldState = coldRecord(coldState, to); await store.set(coldState); note = " Cold emails today: " + (COLD_DAILY_LIMIT - coldLeft(coldState)) + " of " + COLD_DAILY_LIMIT + "."; } catch (e) { /* the draft is saved either way */ } }
            if (COLD_NOTIFY_SENDERS.includes(from)) {
              // Tania, Dec 21 2026: every cold email also goes on her Cold email list in WorkPilot (name, company, phone from the hand-off when it had them).
              try {
                const crm = (ctx && ctx.crmStore) || defaultCrmStore;
                await crm.set(crmAdd(await crm.get(), Object.assign({ to, subject, by: from }, parseLeadInfo((ctx && ctx.leadInfoText) || ""))));
                note += " It is also on your Cold email list in WorkPilot.";
              } catch (e) { /* the draft is saved either way */ }
              try { await ((ctx && ctx.tellMariska) || defaultTellMariska)("📨 From Eva (automatic): I added the cold email **\"" + subject + "\"** to **" + to + "** (written by " + first(from) + ") to your Gmail drafts, ready for you to review and send." + note); } catch (e) { /* the draft is saved either way */ }
            }
          }
        } else if (op === "reply") {
          const tid = clean(parts[1] || "", 100), body = clean(parts.slice(2).join("|"), 30000).trim();
          if (containsToolArtifact(body)) { done.push("❌ No reply draft saved: the generated text had leftover internal markup in it (looks like a model artifact, not real content) -- flagged for review instead of going to Gmail."); continue; }
          const r = await scriptCall({ action: "reply_draft", threadId: tid, text: body });
          done.push(r && r.ok ? "✅ Reply draft saved in that email thread (Gmail → Drafts)." : "❌ The reply draft was NOT saved (" + ((r && r.error) || "no confirmation") + ").");
        } else if (op === "sendnew") {
          // Tania, Dec 23 2026: "prepare an email, I read it in our chat, once I tell her ok to send she goes and sends it out". Same guards as
          // send (only on Tania's own message, one per message), but the text she approved in the chat is saved as a draft and that exact draft is sent.
          if (!sendAllowed(ctx && ctx.taniaText)) { done.push("⚠️ Not sent. I only send an email after you read it here and tell me in your own message to send it (for example \"send it\")."); continue; }
          if (sentThisTurn >= 1) { done.push("⚠️ Not sent. I send one email per message, so tell me which one next."); continue; }
          const to = clean(parts[1] || "", 120), subject = clean(parts[2] || "", 200), body = clean(parts.slice(3).join("|"), 30000).trim();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { done.push("❌ Not sent: \"" + clean(to, 80) + "\" isn't a valid email address."); continue; }
          if (!subject || !body) { done.push("❌ Not sent: I need both the subject and the full email text."); continue; }
          if (containsToolArtifact(subject) || containsToolArtifact(body)) { done.push("❌ Not sent to **" + to + "**: the text had leftover internal markup in it. Nothing went out."); continue; }
          if (ctx && ctx.from && COLD_CAP_SENDERS.includes(ctx.from)) { done.push("⚠️ Not sent: cold emails from Tatiana or Dispatch only go to your Drafts, never straight out."); continue; }
          const html = body.split(/\n{2,}/).map((p) => "<p>" + p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>") + "</p>").join("");
          sentThisTurn++;
          const d = await scriptCall({ action: "draft", to, subject, text: body, html, fromName: "Tania | WebSwan" });
          if (!(d && d.ok && d.draftId)) { done.push("❌ NOT sent: Gmail did not save the email first (" + ((d && d.error) || "no confirmation") + "). Nothing went out."); continue; }
          const r = await scriptCall({ action: "send_draft", draftId: d.draftId, to });
          done.push(r && r.ok ? "📨 Sent to **" + clean(r.to || to, 120) + "**: \"" + clean(r.subject || subject, 160) + "\"." : "❌ NOT sent (" + ((r && r.error) || "no confirmation") + "). Nothing went out; the email is saved in your Gmail Drafts.");
        } else if (op === "send") {
          // Tania, Dec 11 2026: "eva should be able to click send on an email i specifically tell her to". Only from Tania's own chat message.
          if (!sendAllowed(ctx && ctx.taniaText)) { done.push("⚠️ Not sent. I only send an email when you tell me in your own message to send it (for example \"send the Bruce draft\")."); continue; }
          if (sentThisTurn >= 1) { done.push("⚠️ Not sent. I send one email per message, so tell me which one next."); continue; }
          const target = clean(parts[1] || "", 120), subj = clean(parts.slice(2).join("|"), 200);
          const body = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(target) ? { action: "send_draft", to: target, subject: subj } : /^[\w-]{8,60}$/.test(target) ? { action: "send_draft", draftId: target, to: clean(subj, 120) } : null;
          if (!body) { done.push("❌ Not sent: I need the recipient's email address (and the subject if there is more than one draft to them)."); continue; }
          sentThisTurn++;
          const r = await scriptCall(body);
          done.push(r && r.ok ? "📨 Sent to **" + clean(r.to || target, 120) + "**: \"" + clean(r.subject || "", 160) + "\"." : "❌ NOT sent (" + ((r && r.error) || "no confirmation") + "). Nothing went out; the draft is still in your Gmail Drafts.");
        } else if (op === "trash") {
          const ids = (parts[1] || "").split(/[\s,]+/).map((x) => clean(x, 40)).filter((x) => /^[\w-]{6,40}$/.test(x)).slice(0, 300);
          if (!ids.length) { done.push("❌ Nothing moved: I didn't have the email IDs."); continue; }
          const r = await scriptCall({ action: "trash", ids });
          done.push("🧹 Moved **" + ((r && r.moved) || 0) + "** of " + ids.length + " emails to Trash (Gmail keeps them 30 days).");
        } else if (op === "clean") {
          // Listing and trashing in one chat request runs past Netlify's 30 seconds, so cleaning runs as a background job in small batches.
          const kind = (parts[1] || "").toLowerCase().trim().replace("junk", "spam");
          if (!CLEAN_Q[kind]) { done.push("❌ I can clean spam, promotions, social or old read emails."); continue; }
          if (!startJobs) { done.push("❌ Cleaning couldn't start here."); continue; }
          await startJobs(["eva_clean:" + kind]);
          done.push("🧹 Cleaning **" + kind + "** now in the background; I'll post how many I moved to Trash in a few minutes.");
        } else done.push("❌ I don't know the Gmail action \"" + clean(op, 30) + "\".");
      }
    } catch (e) { done.push("❌ That didn't go through (" + clean(e.message || e, 140) + ")."); }
  }
  return { text: out + (done.length ? "\n\n" + done.join("\n") : ""), done, deferredMariska };
}
