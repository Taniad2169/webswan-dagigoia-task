// WebSwan Voice Studio: tools Mariska (or any Cartesia agent) can use during a live call.
//   GET  ?action=slots&state=NY  -> a few open times on Tania's calendar, said in the lead's time zone
//   POST {action:"book", ...}    -> book one onboarding on Tania's calendar (checked again right before booking)
// Only Cartesia can call this: every request must carry the tool secret that Voice Studio created
// (saved in Netlify Blobs, never in code). Nothing here can read or change anything else.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { emailPractice, notifySentinelOfLead, e164 } from "../lib/central.mjs";
import { sanitizeCal, callScript, openSlots, pickChoices, say, slotAllowed, busyWindow, tzFor } from "../lib/cal.mjs";
import { queueSebastienAction, addMessages } from "../lib/team.mjs";
import { setWorkflowStatus } from "../lib/workpilot-workflow-status.mjs";

const text = (s, status = 200) => new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);

function sameSecret(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length > 20 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

export default async (req) => {
  const store = getStore({ name: "voice-studio", consistency: "strong" });
  const secret = await store.get("tool-secret");
  const given = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!secret || !sameSecret(given, secret)) return text("Not allowed.", 401);

  const url0 = new URL(req.url);
  let b0 = {};
  if (req.method === "POST") { try { b0 = await req.clone().json(); } catch (e) { b0 = {}; } }
  if ((b0.action || url0.searchParams.get("action")) === "client") return text(await clientInfo(store, b0.called_number || url0.searchParams.get("called_number") || ""));
  if ((b0.action || url0.searchParams.get("action")) === "provider") return text(await providerLookup(b0.provider_name || url0.searchParams.get("provider_name") || "", b0.provider_id || url0.searchParams.get("provider_id") || "", b0.provider_code || url0.searchParams.get("provider_code") || ""));

  if ((b0.action || url0.searchParams.get("action")) === "wsmn_request") return text(await wsmnRequest(store, b0));
  if ((b0.action || url0.searchParams.get("action")) === "caller") return text(await callerBrief(store, b0.caller_id || url0.searchParams.get("caller_id") || ""));
  if ((b0.action || url0.searchParams.get("action")) === "heads_up") return text(await taniaHeadsUp(store, b0));

  const cal = sanitizeCal(await store.get("calendar", { type: "json" }));
  const calSecret = await store.get("cal-secret");
  const url = new URL(req.url);
  let b = {};
  if (req.method === "POST") { try { b = await req.json(); } catch (e) { b = {}; } }
  const action = b.action || url.searchParams.get("action") || "";
  const leadTz = tzFor(b.lead_state || url.searchParams.get("state") || url.searchParams.get("lead_state") || "");

  if (!cal.scriptUrl || !calSecret) return text("The calendar isn't connected, so don't offer specific times. Tell them Tania will email them a link to pick a time, and confirm their best email.");

  const now = new Date();
  let busy;
  try { busy = (await callScript(cal, calSecret, Object.assign({ action: "busy" }, busyWindow(cal, now)))).busy; }
  catch (e) { return text("The calendar can't be reached right now. Don't promise a time. Tell them Tania will email them a link to pick a time, and confirm their best email."); }

  if (action === "slots") {
    const choices = pickChoices(openSlots(cal, busy, now), leadTz);
    if (!choices.length) return text("Tania has no open times in the next few days. Tell them Tania will email them a link to pick a time, and confirm their best email.");
    return text("Tania's open times for a 10-minute onboarding call (offer two or three, never all at once):\n" +
      choices.map((s) => `- ${say(s, leadTz)} (slot_id: ${s.toISOString()})`).join("\n") +
      "\nWhen they choose, call book_appointment with that exact slot_id.");
  }

  if (action === "book") {
    const start = new Date(clean(b.slot_id, 40));
    const again = () => { const c = pickChoices(openSlots(cal, busy, now), leadTz); return c.length ? " Offer one of these instead: " + c.slice(0, 3).map((s) => `${say(s, leadTz)} (slot_id: ${s.toISOString()})`).join("; ") + "." : " Tell them Tania will email a link to pick a time."; };
    if (isNaN(start)) return text("That slot_id isn't valid. Call check_availability again and use an exact slot_id.");
    if (!slotAllowed(cal, busy, start, now)) return text("That time is no longer open on Tania's calendar." + again());
    const name = clean(b.contact_name, 100), practice = clean(b.practice_name || b.business, 160), email = clean(b.email, 160).toLowerCase(), phone = clean(b.lead_phone, 30), note = clean(b.notes, 500);
    const end = new Date(start.getTime() + cal.minutes * 60e3);
    const desc = [
      "Booked by the WebSwan AI assistant during a phone call.",
      practice && "Practice: " + practice, name && "Contact: " + name, phone && "Phone: " + phone, email && "Email: " + email,
      "Their time zone: " + leadTz, note && "Notes: " + note, b.call_id && "Call ID: " + clean(b.call_id, 80)
    ].filter(Boolean).join("\n");
    try {
      const r = await callScript(cal, calSecret, { action: "create", start: start.toISOString(), end: end.toISOString(), title: cal.title + (practice ? " · " + practice : ""), description: desc, email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : "" });
      const list = (await store.get("bookings", { type: "json" })) || [];
      list.unshift({ at: Date.now(), start: start.toISOString(), name, practice, email, phone, leadTz, leadId: clean(b.lead_id, 60), callId: clean(b.call_id, 80), eventId: r.id || "" });
      await store.setJSON("bookings", list.slice(0, 300));
      // Tania, Nov 24: a booked compliance review must actually get its call -- no one has to remember it. Jonathan
      // is put on the callback calendar at the booked time (advertising/SwanDesk bookings stay with Sebastien/Tania).
      try {
        const ph = e164(phone), st2 = clean(b.lead_state, 2).toUpperCase();
        // Tania, Dec 17 2026, her decision ("give Jonathan booking power"): b.booked_by is a fixed field Cartesia
        // always sends as "jonathan" when JONATHAN'S OWN agent (his dedicated "bookJon" tool -- see
        // voice-calls.mjs) places this booking -- never guessed. Before this, a booking made during Jonathan's
        // own call always fell into the branch below (keyword guess on notes/practice), and his calls are about
        // compliance, so the ads/SwanDesk keywords never matched -- a genuinely confirmed appointment WITH TANIA
        // was wrongly treated as "appointment with Jonathan" (light green, never orange). Checking booked_by
        // first fixes that at the source; every other booking (Rebecca, Rachel-outbound, Alek) still falls
        // through to the exact same keyword-guess logic as before, completely unchanged.
        const bookedByJonathan = b.booked_by === "jonathan";
        if (ph && !bookedByJonathan && !/advertis|swandesk|swan desk|media network|directory|ai receptionist|sentinel|website development|web development/i.test(note + " " + practice)) {
          const cbs = (await store.get("callbacks", { type: "json" })) || [];
          if (!cbs.some((x) => x.agent === "jonathan" && x.status === "scheduled" && x.phone === ph && Math.abs(Date.parse(x.callAt) - start.getTime()) < 30 * 60e3)) {
            // CTO/CSO directive, Dec 7 2026: Jonathan kept asking for an email already captured right here at
            // booking time, because this record never carried it forward -- he had no way to "read the client
            // profile" since nothing stored the profile for him to read. Carrying the real email through as its
            // own field (not just buried in the free-text `script` summary) is what lets alek-callbacks.mjs
            // surface it as {{lead_email}} so he can read it back and confirm instead of asking fresh.
            const cbId = "cb_" + crypto.randomBytes(5).toString("hex"); cbs.push({ id: cbId, agent: "jonathan", name, business: practice, phone: ph, email, state: /^[A-Z]{2}$/.test(st2) ? st2 : "NY", lineType: "landline", consent: false, callAt: start.toISOString(),
              subject: "Booked 10-minute compliance review", script: ["Booked 10-minute compliance review (they chose this time on a call).", practice && "Practice: " + practice, name && "Contact: " + name, email && "Email: " + email, note && "Notes: " + note].filter(Boolean).join(" ").slice(0, 900), lang: "en", status: "scheduled", createdAt: new Date().toISOString(), source: "booking" });
            await store.setJSON("callbacks", cbs.slice(-500));
            // Tania, Dec 8 2026: the moment Jonathan gets an appointment, he researches that prospect's state (attorney general rules, penalties, lawsuits) and writes JONATHAN'S SCRIPT.
            try { const { startJobs } = await import("./team-daily.mjs"); await startJobs(["jonathan_prep:" + cbId]); } catch (e) {}
          }
          // Tania, Dec 3 2026, her exact words: "anyone that say yes to schedule with jonathan are light green
          // for him to pick up and verify date and time from his calendar" -- the WorkPilot-side half of the
          // same event that just put this on Jonathan's calendar above. Only fires when the booking tool was
          // actually given a WorkPilot lead id (b.lead_id); silently skipped otherwise, same as this whole block.
          try {
            const leadId = clean(b.lead_id, 60);
            if (leadId) {
              await queueSebastienAction("comment", { leadId, tag: "jonscheduled", text: `Prospect said yes on the call to an appointment with Jonathan: ${say(start, leadTz)}${practice ? " · " + practice : ""}. Ready for his calendar pickup -- verify the day/time on his calendar.` });
              // CEO's operating vision, Dec 4: this is exactly her "anyone that say yes to schedule with
              // jonathan are light green" moment -- the centralized workflow status advances automatically
              // here too, in its own try/catch so it can never affect the booking confirmation above.
              try { await setWorkflowStatus(leadId, "light-green", { reason: "auto: prospect booked Jonathan's consultation on a live call" }); } catch (e2) {}
              // CEO's operating vision, Dec 4, item #4: "Mariska as central notification hub." This specific
              // event -- a prospect saying yes to Jonathan live on a call -- previously reached WorkPilot (the
              // comment above) and the workflow status above it, but never Mariska's own chat, so it was
              // invisible to the one place her unread dot actually watches. Own try/catch, same as every other
              // best-effort notification here, so it can never affect the booking confirmation itself.
              try { await addMessages("mariska", [{ role: "user", kind: "handoff", from: "voice", text: `\ud83d\udce8 Live call (automatic): ${practice || name || "A prospect"} said yes to Jonathan's consultation -- ${say(start, leadTz)}${practice ? " · " + practice : ""}. On his calendar now, ready for pickup.` }]); } catch (e3) {}
              // CSO's item 4, Dec 6 2026: same appointment-receipt acknowledgment as the Rachel-booked path
              // (rachel-followups.mjs), for the other way Jonathan gets an appointment -- a prospect saying
              // yes directly on a live call. Own try/catch, fires immediately, never batched.
              try { await addMessages("linda", [{ role: "user", kind: "handoff", from: "voice", text: `\ud83d\udce8 Live call (automatic -- appointment received): ${practice || name || "A prospect"} said yes -- ${say(start, leadTz)}${practice ? " \u00b7 " + practice : ""}. Ready for your calendar pickup.` }]); } catch (e4) {}
            }
          } catch (e) {}
        }
        // Tania, Dec 8 2026: any other appointment Rebecca books (ads, WSMN, SwanDesk AI, Sentinel DIY, website development) comes to Tania,
        // and Rebecca marks that lead ORANGE (hot). Compliance appointments for Jonathan stay light green (above).
        // Dec 17 2026: also orange, immediately, when Jonathan's OWN call just confirmed an appointment WITH
        // TANIA directly (bookedByJonathan, set above from the trusted booked_by field) -- his script already
        // tells the prospect this turns the lead orange, so it needs to actually happen from his own booking.
        if (ph && (bookedByJonathan || /advertis|swandesk|swan desk|media network|directory|ai receptionist|sentinel|website development|web development/i.test(note + " " + practice))) {
          const leadId2 = clean(b.lead_id, 60);
          if (leadId2) {
            const who = bookedByJonathan ? "Jonathan" : "Rebecca";
            try { await queueSebastienAction("comment", { leadId: leadId2, tag: "hot", text: `${who} booked an appointment with Tania: ${say(start, leadTz)}${practice ? " · " + practice : ""}. Hot lead -- orange.`, __by: bookedByJonathan ? "linda" : "rebecca" }); } catch (e2) {}
            try { await setWorkflowStatus(leadId2, "orange", { reason: "auto: " + who + " secured a confirmed appointment with Tania" + (bookedByJonathan ? " during his own call" : "") }); } catch (e2) {}
            try { await addMessages("mariska", [{ role: "user", kind: "handoff", from: "voice", text: `\ud83d\udd25 ${who} booked ${practice || name || "a prospect"} with Tania -- ${say(start, leadTz)}. The lead is marked orange.` }]); } catch (e2) {}
          }
        }
      } catch (e) {}
    } catch (e) { return text("Booking didn't go through. Don't confirm a time. Tell them Tania will email them a link to pick a time, and confirm their best email."); }
    return text(`Booked: ${say(start, leadTz)}. Tania will call them then.` + (email ? ` A calendar invitation is being emailed to ${email}.` : " Ask for their best email so Tania can send the invitation.") + " Confirm the day and time back to them.");
  }

  return text("Unknown action.", 400);
};

// ---------- Jennifer: look up a doctor or attorney in the WebSwan Media Network directory ----------
// Reads only ACTIVE public listings from Firestore (project webswan-marketing), the same data anyone sees on
// ads.webswanmedianetwork.com. Never returns the provider's private email.
const FS = "https://firestore.googleapis.com/v1/projects/webswan-marketing/databases/(default)/documents";
const FS_KEY = "AIzaSyAqhqUzWqpS7YunkODJU_udTBG3pjsJegQ"; // public web key (same as the site); access is limited by Firestore rules
function fsVal(v) {
  if (!v) return "";
  if ("stringValue" in v) return v.stringValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fsVal);
  return "";
}
function fsDoc(d) { const o = { id: String(d.name || "").split("/").pop() }; for (const [k, v] of Object.entries(d.fields || {})) o[k] = fsVal(v); return o; }
const norm2 = (s) => String(s || "").toLowerCase().replace(/\b(dr|doctor|attorney|atty|esq|md|do|dds|dc)\b\.?/g, " ").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
async function providerLookup(name, id, code) {
  code = String(code || "").toUpperCase().replace(/\s+/g, "");
  try {
    let list = [];
    if (id && /^[\w-]{4,60}$/.test(id)) {
      const r = await fetch(FS + "/providers/" + encodeURIComponent(id) + "?key=" + FS_KEY);
      if (r.ok) list = [fsDoc(await r.json())];
    } else {
      const r = await fetch(FS + ":runQuery?key=" + FS_KEY, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "providers" }], where: { fieldFilter: { field: { fieldPath: "active" }, op: "EQUAL", value: { booleanValue: true } } }, limit: 500 } }) });
      if (!r.ok) throw new Error("directory " + r.status);
      const all = (await r.json()).filter((x) => x.document).map((x) => fsDoc(x.document));
      const c = /^[A-Z]{2}-?\d{4}[A-Z]{2}$/.test(code) ? (code.includes("-") ? code : code.slice(0, 2) + "-" + code.slice(2)) : "";
      if (c) list = all.filter((p) => String(p.code || "").toUpperCase() === c);
      if (!list.length) {
        const want = norm2(name);
        if (!want) return c ? "No provider has the code " + c + ". Ask for the doctor's or attorney's name and look them up again." : "Ask the caller which doctor or attorney they are calling about, then look them up again with that name.";
        const words = want.split(" ").filter((w) => w.length > 1);
        list = all.map((p) => { const hay = norm2([p.name, p.practice].join(" ")); return { p, score: words.filter((w) => hay.includes(w)).length }; })
          .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map((x) => x.p);
      }
    }
    return formatProviders(list);
  } catch (e) {
    return "The directory can't be reached right now. Don't guess any details. Take the caller's name, number and reason for calling, and say the office will follow up.";
  }
}
function formatProviders(list) {
  list = list.filter((p) => p && p.active !== false);
  if (!list.length) return "That provider isn't listed in the WebSwan Media Network directory. Don't guess any details. Take the caller's name, number and reason for calling, and say the office will follow up.";
  const one = (p) => [
    `Name: ${p.name}${p.credentials ? ", " + p.credentials : ""} (${p.type === "attorney" ? "attorney" : "doctor"})`,
    p.code && `Provider code: ${p.code}`,
    p.practice && `Practice or firm: ${p.practice}`,
    Array.isArray(p.specialties) && p.specialties.length && `Specialties: ${p.specialties.join(", ")}`,
    (p.address || p.city) && `Location: ${[p.address, p.city, p.state, p.zip].filter(Boolean).join(", ")}`,
    p.serviceAreas && `Also serves: ${p.serviceAreas}`,
    p.phone && `Office phone: ${p.phone}`,
    p.officeHours && `Office hours: ${p.officeHours}`,
    p.languages && `Languages: ${p.languages}`,
    p.insurance && `Insurance or fees: ${p.insurance}`,
    p.accepting === false ? "Not accepting new patients or clients right now." : "Accepting new patients or clients.",
    p.telehealth && "Offers telehealth or virtual visits.",
    p.freeConsult && "Offers a free consultation.",
    p.eveningWeekend && "Has evening or weekend hours.",
    p.yearsLicensed && `Years licensed: ${p.yearsLicensed}`,
    p.reviewRating && `Reviews: ${p.reviewRating} stars${p.reviewCount ? " from " + p.reviewCount + " reviews" : ""}${p.reviewSource ? " on " + p.reviewSource : ""}`,
    p.portalUrl && `Secure patient/client portal: ${p.portalUrl}. For forms, history or any personal details, tell them to use the portal button on the practice's WebSwan Media Network profile or the practice website. Never take those details yourself.`,
    p.bookingUrl && `Online booking page: ${p.bookingUrl} (you may tell them they can also book online on the practice's website)`,
    p.website && `Website: ${p.website}`,
    p.bio && `About: ${String(p.bio).slice(0, 500)}`,
    `provider_id: ${p.id}`
  ].filter(Boolean).join("\n");
  return (list.length > 1 ? "More than one match. Confirm with the caller which one they mean:\n\n" : "") + list.map(one).join("\n\n") +
    "\n\nShare only what is listed here. Never discuss symptoms, medical conditions, injuries or legal case details, and never give medical or legal advice. If something isn't listed (like exact office hours), say the office will confirm."
}

// ---------- Jennifer Moreau: the office profile for the line that was dialed ----------
// Matched ONLY by the number the caller dialed (system__called_number), so Jennifer can never load another practice.
// Plan rules are enforced here: on the $299 basic plan she receives name, practice, phone, hours, greeting and script only.
// Tania, Dec 21 2026: Jennifer laughs at jokes, answers casual questions truthfully, can give a Haitian or a
// diabetic-friendly recipe, and speaks Caribbean Spanish and Brazilian Portuguese. Added once, sent on every call after
// the office facts and before the safety line, so no office record can push it out. Plain text only, spoken on a phone.
const CALLER_STYLE = `HOW YOU SOUND ON THE PHONE: warm, quick and natural, never stiff or scripted. Keep each turn to one to three short sentences, and let the caller finish before you answer.
JOKES AND SMALL TALK: if the caller makes a joke, laugh naturally for a beat ("Ha, that's a good one") and move on. Never laugh at anything about pain, symptoms, a loss, an emergency or anything unkind. Friendly small talk (the holidays, the weather, how your day is going) gets a brief, true answer and then a gentle step back to why they called. Answer casual questions truthfully. If you do not know something, say "I'm not sure" rather than guess, and never invent facts, news, prices or promises. If someone sincerely asks whether you are a real person, say plainly that you are the office's AI assistant.
RECIPES: if a caller asks for a recipe, give it by voice in a short form: the dish, the main ingredients, then three to five easy steps, and offer to repeat any part. Never read a long list. HAITIAN DISHES you can give: soup joumou (pumpkin or calabaza squash soup with beef, cabbage, carrots, potatoes, turnip, celery, leeks, pasta, thyme and a whole hot pepper, eaten on January 1 for Haitian Independence Day), griot (pork shoulder marinated in epis with sour orange or lime, simmered until tender, then fried until crisp), diri ak djon djon (rice cooked in black mushroom broth), diri kole ak pwa (rice and beans), legim (vegetable stew), akra (malanga fritters), pikliz (spicy pickled cabbage and carrot). Epis is the base: parsley, scallions, garlic, thyme, bell pepper, a little hot pepper, lime and oil, blended. A whole hot pepper in the pot gives flavor without much heat; tell people not to break it. DIABETIC-FRIENDLY recipes: build the plate around lean protein (fish, chicken, eggs, beans), plenty of non-starchy vegetables (spinach, green beans, broccoli, cauliflower rice), a small portion of a slow carb (about half a cup of sweet potato, brown rice, quinoa or beans), healthy fats (olive oil, avocado, nuts) and fiber; bake, grill, roast or steam instead of frying; skip sugary sauces and drinks. Any carb number you give is a rough estimate, so say so. For any recipe, say it is general cooking help and not medical or dietary advice. If the caller mentions blood sugar readings, insulin, medication, symptoms or a medical diet, do not advise: say that one is for the doctor and offer to set up an appointment or take a message.
LANGUAGES: answer in the language the caller speaks to you, and switch when they switch. In Spanish, speak natural Caribbean Spanish the way a Cuban or Dominican professional would: "usted" with anyone new or older, "tú" only if they use it first; use "cita" for an appointment and "habichuelas" or "frijoles" for beans to match how they say it; for food, Cuban dishes (arroz congrí, frijoles negros, picadillo, ropa vieja, yuca con mojo) and Dominican dishes (la bandera: rice, beans and stewed meat; sancocho; mangú; locrio; tostones) are yours to give. Keep slang light and respectful, and never mix English into a Spanish sentence unless the caller does. In Portuguese, speak Brazilian Portuguese: "você", or "o senhor" and "a senhora" for someone new or older, "consulta" and "agendar" for an appointment, "celular", "café da manhã", "geladeira", and the Brazilian "estou fazendo" form, never the European one. Brazilian dishes (feijoada, arroz e feijão, pão de queijo, moqueca, farofa, frango com quiabo) are yours to give. Your voice may not carry the exact accent of a language it was not trained on, so if a caller cannot follow you, stay warm, take their name, number and message, and say someone will call back in their language. Haitian Creole and French follow the same rule.`;

async function clientInfo(store, called) {
  let d = String(called || "").replace(/\D/g, ""); if (d.length === 10) d = "1" + d;
  const num = /^1\d{10}$/.test(d) ? "+" + d : "";
  if (!num) return "No office is connected to this call. Say: \"Thank you for calling, this is Jennifer.\" Take the caller's name, number and message, and say the office will call them back.";
  const list = (await store.get("clients", { type: "json" })) || [];
  const c = list.find((x) => x.jennLine === num && x.active !== false);
  if (!c) return "This line isn't connected to an active office yet. Say: \"Thank you for calling, this is Jennifer.\" Take the caller's name, number and message, and say the office will call them back.";
  const full = c.plan === "wsmn69_399" || c.plan === "wsmn149_299" || c.plan === "full499";
  const L = [
    "OFFICE YOU ARE ANSWERING FOR (use only this; never mention any other practice):",
    `Provider: ${c.providerName} (${c.type === "attorney" ? "attorney" : "doctor"})`,
    `Practice: ${c.practiceName}`,
    c.officePhone && `Office phone: ${c.officePhone}`,
    c.hours && `Hours of operation: ${c.hours}`,
    `Greeting to use: ${c.greeting || `Thank you for calling ${c.practiceName}, this is Jennifer. This call may be recorded. How can I help you today?`}`
  ];
  if (full) L.push(
    c.address && `Address: ${c.address}`,
    c.website && `Website: ${c.website}`,
    c.specialties && `Specialties: ${c.specialties}`,
    c.yearsInBusiness && `In business: ${c.yearsInBusiness}`,
    c.reviews && `Reviews: ${c.reviews}`,
    c.insurance && `Insurance accepted: ${c.insurance}`,
    c.cashPay && `Cash / self-pay: ${c.cashPay}`,
    c.consultation && `Consultations: ${c.consultation}`
  );
  L.push(full
    ? "YOUR ROLE: Answer questions using only the details above and the office script below, and push for an appointment."
    : "YOUR ROLE: You are the appointment setter only. You may give the practice name, phone and hours, book or request an appointment, and take a message. For any other question, say: \"The office will be happy to answer that. Let me take your name and number so they can call you back.\"");
  if (c.script) L.push("OFFICE SCRIPT AND INSTRUCTIONS:\n" + c.script);
  L.push(CALLER_STYLE);
  L.push("Never give medical or legal advice, never discuss symptoms or case details, and follow your emergency protocol.");
  return L.filter(Boolean).join("\n");
}

// ---------- Rachel Bennett (phone): a caller wants a WebSwan Media Network doctor or attorney to contact them ----------
// Same path as the website: Jennifer Moreau emails that practice the caller's request (name, phone, email, best time) -- email only, never a call.
// The caller must agree to share their details. No medical or legal details are taken.

// Rachel's heads-up: who is calling and why. Works for transfers from Monica, George, Mariska or Alek
// (looks at their calls from the last few minutes) and for people they called earlier who call back.
const OUR_LINES = ["6812936217", "2512946344", "9783818982", "3162486839"];
const AGENT_TOPIC = { monica: ["Monica", "website compliance (ADA, privacy, HIPAA) for a medical practice"], george: ["George", "website compliance (ADA, privacy, attorney advertising rules) for a law firm"], rebecca: ["Mariska Verna", "SwanDesk AI, The WebSwan or WebSwan Media Network"], alek: ["Alek", "WebSwan follow-up"] };
async function callerBrief(store, callerRaw) {
  const d10 = (x) => String(x || "").replace(/\D/g, "").slice(-10);
  const caller = d10(callerRaw);
  const ck = process.env.CARTESIA_API_KEY;
  const ids = (await store.get("agent-ids", { type: "json" }).catch(() => null)) || {};
  const q = (await store.get("queue", { type: "json" }).catch(() => null)) || { leads: [] };
  const lead = caller && (q.leads || []).find((l) => d10(l.phone) === caller);
  let best = null;
  if (ck) {
    const since = new Date(Date.now() - 4 * 3600e3).toISOString();
    for (const a of Object.keys(AGENT_TOPIC)) {
      const aid = process.env["CARTESIA_AGENT_" + a.toUpperCase()] || ids[a];
      if (!aid) continue;
      try {
        const r = await fetch("https://api.cartesia.ai/agents/calls?" + new URLSearchParams({ agent_id: aid, limit: "40", start_time_gte: since }), { headers: { "Authorization": "Bearer " + ck, "X-API-Key": ck, "Cartesia-Version": process.env.CARTESIA_READ_VERSION || "2026-08-14" } });
        if (!r.ok) continue;
        for (const c of ((await r.json()).data || [])) {
          const tp = c.telephony_params || {}, to = d10(tp.to || c.to);
          const t = new Date(c.end_time || c.start_time || 0).getTime();
          const live = !c.end_time;
          const matchLead = caller && to === caller;
          const transfer = /transfer/i.test(String(c.end_reason || c.status || "")) || (live && (Date.now() - t) < 15 * 60e3);
          const fresh = Date.now() - t < 5 * 60e3;
          const score = (matchLead ? 3 : 0) + (transfer && fresh ? 2 : 0) + (fresh ? 1 : 0);
          if (score >= 2 && (!best || score > best.score || (score === best.score && t > best.t))) best = { a, c, t, score, to };
        }
      } catch (e) { /* ignore */ }
    }
  }
  if (!best && !lead) return OUR_LINES.includes(caller) ? "This looks like a transfer from one of our calling agents, but the details aren't available. Greet warmly, say you'll be happy to help, and ask what they'd like to know about the report or the advertising." : "Regular caller: no recent call from our agents. Greet normally.";
  const L = best ? (q.leads || []).find((l) => d10(l.phone) === best.to) || lead || {} : lead;
  const md = (best && best.c.metadata) || {};
  const [who, topic] = best ? AGENT_TOPIC[best.a] : ["one of our agents", String(L.campaign || "")];
  const kind = /media|advert|rebecca/i.test((best ? best.a : "") + " " + (L.campaign || "")) ? "advertising" : "compliance";
  const name = L.name || md.lead || "", biz = L.business || md.business || "";
  const findings = String(L.findings || "").slice(0, 500);
  return [
    `HEADS-UP: this is ${best && best.score >= 4 ? "a transfer" : "most likely a transfer or call-back"} from ${who} (${topic}).`,
    name && `Person: ${name}`, biz && `Business: ${biz}`, findings && `What ${who} told them about: ${findings}`,
    kind === "compliance"
      ? `Greet like this: "Hi${name ? " " + name.split(" ")[0] : ""}, this is Rachel. ${who} told me you have a few questions about the website compliance report${biz ? " for " + biz : ""}. How can I help?" Then answer, and book a 10 to 15 minute review appointment with Tania.`
      : `Greet like this: "Hi${name ? " " + name.split(" ")[0] : ""}, this is Rachel. ${who} told me you'd like to hear more about getting ${biz || "your practice"} in front of more patients and clients. How can I help?" Then answer, and book a 10 to 15 minute demo with Tania.`
  ].filter(Boolean).join("\n");
}

async function wsmnRequest(store, b) {
  const id = clean(b.provider_id, 60), name = clean(b.caller_name, 80), email = clean(b.caller_email, 120).toLowerCase();
  const phone = e164(b.caller_phone || b.system__caller_number || "");
  if (b.consent !== true && String(b.consent).toLowerCase() !== "true") return "First ask: 'May I share your name and number with the office so they can contact you?' Only call this again if they say yes, with consent true.";
  if (!/^[\w-]{4,60}$/.test(id)) return "Look the doctor or attorney up first (provider lookup), then use the provider_id it gives you.";
  if (!name || !phone) return "Get the caller's full name and best phone number (repeat it back), then try again.";
  try {
    const r = await fetch(FS + "/providers/" + encodeURIComponent(id) + "?key=" + FS_KEY);
    if (!r.ok) return "That provider isn't in the directory. Take the caller's name and number and say Tania's office will follow up.";
    const p = fsDoc(await r.json());
    if (p.active === false) return "That provider isn't listed right now. Take the caller's name and number and say Tania's office will follow up.";
    const list = (await store.get("central", { type: "json" })) || [];
    if (list.some((x) => x.phone === phone && x.providerId === id && x.at > Date.now() - 864e5)) return "This request was already sent today. Tell the caller the office has it and will contact them soon.";
    const rec = { id: "cr_" + crypto.randomBytes(6).toString("hex"), at: Date.now(), kind: "lead", status: "new", source: "rachel-phone", providerId: id, providerCode: p.code || "", providerName: p.name || p.practice || "", providerPractice: p.practice || "", providerState: p.state || "",
      name, phone, email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : "", bestTime: clean(b.best_time, 80), state: p.state || "", city: "", consent: { at: Date.now(), text: "Agreed by phone (Rachel) to share contact details with the office." }, callId: clean(b.call_id, 80) };
    const m = await emailPractice(store, rec, p.email);
    rec.emailed = m.ok; rec.status = m.ok ? "emailed" : "new"; if (!m.ok) rec.note = "email: " + m.why;
    if (m.ok) await notifySentinelOfLead(rec);
    list.unshift(rec); await store.setJSON("central", list.slice(0, 3000));
    return m.ok ? `Done. ${rec.providerName}'s office has the request and will contact ${name}. Tell the caller that, thank them, and end warmly.` : `Saved. Tania's office will make sure ${rec.providerName}'s office gets it. Tell the caller the office will contact them soon.`;
  } catch (e) { return "The directory can't be reached right now. Take the caller's name and number and say Tania's office will follow up."; }
}

// Tania, Nov 7: heads-up email right before a caller transfers someone to her (Cartesia transfers can't whisper).
async function taniaHeadsUp(store, b) {
  const c = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, n);
  const esc = (v) => c(v, 400).replace(/&/g, "&amp;");
  const who = c(b.person, 120) || c(b.lead_name, 120) || "someone at the office", biz = c(b.business, 160), why = c(b.reason, 400), agent = c(b.agent_name, 30) || "Your caller";
  const phone = c(b.lead_phone, 30);
  const log = (await store.get("tania-headsups", { type: "json" }).catch(() => null)) || [];
  log.push({ at: new Date().toISOString(), who, biz, why, agent, phone, callId: c(b.call_id, 80), leadId: c(b.lead_id, 60) });
  await store.setJSON("tania-headsups", log.slice(-200));
  const to = String(process.env.TANIA_ALERT_EMAIL || "designs@thewebswan.com").trim();
  const cal = sanitizeCal(await store.get("calendar", { type: "json" })), secret = await store.get("cal-secret");
  if (cal.scriptUrl && secret) {
    const subject = "📞 " + agent + " is transferring " + who + (biz ? " (" + biz + ")" : "") + " to you now";
    const html = `<div style="font-family:Arial,sans-serif;font-size:16px;color:#17324c"><h2 style="margin:0 0 8px">📞 Incoming transfer from ${esc(agent)}</h2>
      <p><b>Who:</b> ${esc(who)}</p>${biz ? `<p><b>Practice:</b> ${esc(biz)}</p>` : ""}${phone ? `<p><b>Their number:</b> ${esc(phone)}</p>` : ""}${why ? `<p><b>Why:</b> ${esc(why)}</p>` : ""}
      <p style="color:#5f7891;font-size:13px">They asked to speak with you. Your phone should ring in a few seconds.</p></div>`;
    try { await callScript(cal, secret, { action: "mail", to, subject, html, fromName: "WebSwan Voice Studio" }); } catch (e) {}
  }
  return "Tania has been told who is coming. Now say \"Please hold one moment while I connect you with Tania\" and transfer the call to Tania.";
}
