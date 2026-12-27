// Tania, Dec 10 2026: "a notification when someone is working with Sentinel ... I don't want to be embarrassed."
// Drops a short note into Dispatch's chat (the same chat WorkPilot polls to light his green dot) when a visitor starts a
// Sentinel chat, when Sentinel could not answer, and when a visitor finishes. Pure: storage is passed in, so it is
// testable without Netlify.
// Tania, Dec 10 2026 (second ask): "anyone that started a DIY with Sentinel or even talk to him ... just the way we have it
// set up for the games ... with details". So every visitor now gets ONE detailed note (upsertSessionNote below) that is
// rewritten as the chat moves along: who they are as far as they have said, how far along, what they said first. The
// short start/fail/done notes remain for failures and the finish line.
export const WATCH_KIND = "sentinell-watch";
const MERGE_MS = 5 * 60e3; // events within 5 minutes share one note (it is updated, and the dot lights again)
const timeLabel = (ms) => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }) + " PT";

export function watchText(ev, now) {
  const t = timeLabel(now);
  if (ev === "start") return "🟢 Sentinel: a visitor just started a design chat (" + t + "). Watching it.";
  if (ev === "fail") return "⚠️ Sentinel could not answer a visitor at " + t + " (the AI did not respond). Check Sentinel now.";
  if (ev === "done") return "✅ Sentinel: a visitor finished the design chat and the lead was queued (" + t + ").";
  return "";
}

// Returns the new chat array (kept to 500, like game-tracker). A failure note is never merged into a plain "start" note.
export function upsertWatch(chat, ev, now, newId) {
  const text = watchText(ev, now);
  if (!text) return Array.isArray(chat) ? chat : [];
  const h = Array.isArray(chat) ? chat.slice() : [];
  const i = h.length - 1, last = i >= 0 ? h[i] : null;
  if (ev === "start" && last && last.kind === WATCH_KIND && last.ev === "start" && now - Date.parse(last.at || 0) < MERGE_MS) {
    h[i] = Object.assign({}, last, { id: newId, at: new Date(now).toISOString(), text: "🟢 Sentinel: another visitor started a design chat (" + timeLabel(now) + "). Watching it.", count: (last.count || 1) + 1 });
  } else {
    h.push({ id: newId, at: new Date(now).toISOString(), role: "assistant", kind: WATCH_KIND, from: "sentinell", ev, text });
  }
  return h.slice(-500);
}

// ---------------------------------------------------------------------------------------------------------------------
// One detailed note per visitor session, kept up to date as the chat moves. Contact details appear only after the visitor
// typed them to Sentinel (which exists to take them) and they go to Tania's own Dispatch chat -- the same place the finished
// lead email already goes. The note is rewritten ONLY when something worth seeing changed, so a long chat does not keep
// relighting the green dot.
const clip = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const LANGS = { en: "English", es: "Spanish", ht: "Haitian Creole", pt: "Portuguese" };

// snap = { sid, lang, firstMessage, messages, fields, approved, paid, payAmount, leadQueued }
export function sessionNoteBody(snap) {
  const f = (snap && snap.fields) || {};
  const steps = [!!f.businessName, !!f.color, !!f.graphicsChoice, !!(f.phone || f.email), !!f.deliveryChoice];
  const pct = Math.round(steps.filter(Boolean).length / steps.length * 100);
  const status = snap.leadQueued ? "FINISHED -- lead queued in WorkPilot"
    : snap.paid ? "PAID" + (snap.payAmount ? " $" + snap.payAmount : "") + " -- being queued"
    : snap.approved ? "Approved -- being queued"
    : f.deliveryChoice === "pay" ? "At the payment step"
    : f.deliveryChoice === "appointment" ? "Picking an appointment"
    : pct >= 60 ? "Almost there" : "Chatting";
  const delivery = f.deliveryChoice === "appointment"
    ? "appointment " + [f.apptDay, f.apptTime, f.apptTimezone].filter(Boolean).join(" ")
    : f.deliveryChoice === "pay" ? "pay now" : "not chosen yet";
  const lines = [
    "Status: " + status + " (" + pct + "% through the questions)",
    "Language: " + (LANGS[snap.lang] || "English") + " · " + (snap.messages || 0) + " message" + (snap.messages === 1 ? "" : "s") + " so far",
    f.businessName ? "Business: " + clip(f.businessName, 120) + (f.tagline ? " -- \"" + clip(f.tagline, 120) + "\"" : "") : "Business: not given yet",
    f.color ? "Look: " + clip(f.color, 60) + (f.graphicsChoice ? " · graphics: " + (f.graphicsChoice === "custom" ? "wants WebSwan to create them" : "own photos") : "") : "",
    f.phone || f.email ? "Contact: " + [clip(f.phone, 40), clip(f.email, 120)].filter(Boolean).join(" · ") : "Contact: not given yet",
    "Delivery: " + delivery,
    snap.firstMessage ? "First thing they said: \"" + clip(snap.firstMessage, 140) + "\"" : ""
  ].filter(Boolean);
  return lines.join("\n");
}

export function upsertSessionNote(chat, snap, now, newId) {
  if (!snap || !snap.sid) return Array.isArray(chat) ? chat : [];
  const body = sessionNoteBody(snap);
  const h = Array.isArray(chat) ? chat.slice() : [];
  let at = -1;
  for (let i = h.length - 1; i >= 0 && i >= h.length - 150; i--) if (h[i] && h[i].kind === WATCH_KIND && h[i].sid === snap.sid) { at = i; break; }
  if (at >= 0 && h[at].sig === body) return chat; // the SAME array back: nothing new to show: leave the note and the dot alone
  const head = (snap.leadQueued ? "✅" : snap.paid ? "💳" : "🟢") + " Sentinel DIY visitor (" + timeLabel(now) + ")";
  const entry = { id: newId, at: new Date(now).toISOString(), role: "assistant", kind: WATCH_KIND, from: "sentinell", ev: "session", sid: snap.sid, sig: body, text: head + "\n" + body };
  if (at >= 0) h.splice(at, 1); // move the refreshed note to the bottom so the green dot lights again
  h.push(entry);
  return h.slice(-500);
}

// Tania, Dec 12 2026: "sentinel should give notification on everyone that spoke to Sentinel or tried to create a
// landing page or do a compliance audit web analysis etc".
// The DIY design chat already had its per-visitor note (upsertSessionNote above). The self-serve compliance-check
// and website-analysis tool had NOTHING: it emailed her only once a Stripe payment had cleared, so a free Quick
// Test left no trace at all, and a paid tier that got a payment link and was then abandoned left no trace either.
// Those are exactly the people she wants to see -- someone who checked their site and walked away is a lead.
// Same WATCH_KIND as the rest, so it lights Dispatch's green dot alongside them (the dot counts this kind as of
// Dec 12 2026; before that it only counted game-tracker and these notes were written but never shown).
export function auditNoteBody(snap) {
  const s = (snap && snap.scores) || {};
  const score = (label, v) => (typeof v === "number" ? label + " " + v : "");
  const scores = [score("ADA", s.ada), score("cookie/privacy", s.cookie), score("SEO", s.seo)].filter(Boolean).join(" · ");
  const status = snap.paid ? "PAID" + (snap.amount ? " $" + snap.amount : "")
    : snap.payLinkMade ? "Got a payment link -- NOT paid yet"
    : "Free check only -- nothing to pay";
  const contact = [snap.phone ? clip(snap.phone, 40) : "", snap.email ? clip(snap.email, 120) : ""].filter(Boolean).join(" · ");
  const lines = [
    "Status: " + status,
    snap.who ? "Who: " + clip(snap.who, 140) : "",
    "Site checked: " + clip(snap.url, 160),
    "What they picked: " + clip(snap.tierLabel || snap.tier || "Quick Test", 90) + (snap.addAnalysis ? " + Full Website Analysis" : ""),
    scores ? "Scores: " + scores : "",
    snap.state ? "Business state: " + clip(snap.state, 60) : "",
    snap.interest ? "Interested in: " + clip(snap.interest, 90) : "",
    "Contact: " + (contact || "not given"),
  ].filter(Boolean);
  return lines.join("\n");
}

// Same self-updating behaviour as upsertSessionNote: one note per `sid`, refreshed in place and moved to the
// bottom so the dot lights again when something actually changed. An identical snapshot returns the SAME array,
// so re-polling payment status does not light the dot over and over.
export function upsertAuditNote(chat, snap, now, newId) {
  if (!snap || !snap.sid) return Array.isArray(chat) ? chat : [];
  const body = auditNoteBody(snap);
  const h = Array.isArray(chat) ? chat.slice() : [];
  let at = -1;
  for (let i = h.length - 1; i >= 0 && i >= h.length - 150; i--) if (h[i] && h[i].kind === WATCH_KIND && h[i].sid === snap.sid) { at = i; break; }
  if (at >= 0 && h[at].sig === body) return chat;
  const head = (snap.paid ? "💳" : snap.payLinkMade ? "🟡" : "🔎") + " Sentinel compliance check (" + timeLabel(now) + ")";
  const entry = { id: newId, at: new Date(now).toISOString(), role: "assistant", kind: WATCH_KIND, from: "sentinell", ev: "audit", sid: snap.sid, sig: body, text: head + "\n" + body };
  if (at >= 0) h.splice(at, 1);
  h.push(entry);
  return h.slice(-500);
}

// Tania, Dec 12 2026: "when someone interact with rachel on all 3 websites and ads.webswanmedia ... dispatch notifies
// me". RachelBot (rachel-bot.js) is explicitly documented as sending nothing a visitor types anywhere -- so a plain
// chat ("kind: 'chat'") note only ever says a visitor opened up Rachel on a given site; it never carries their
// question. A booking-form submission ("kind: 'booking'") is a visitor knowingly sending Tania their name/business/
// phone already (it already goes to her by email via Formspree) -- that one note does carry what they typed, same
// as any other lead-capture form on her sites. Same WATCH_KIND, so Dispatch's dot lights the same way.
export function rachelNoteBody(snap) {
  const isBooking = snap.kind === "booking";
  const lines = [
    "Site: " + clip(snap.brand || snap.page || "a WebSwan site", 90),
    isBooking ? "They asked Rachel to book an appointment with Tania" : "Opened Rachel and started chatting",
    isBooking && snap.who ? "Who: " + clip(snap.who, 140) : "",
    isBooking && snap.phone ? "Phone: " + clip(snap.phone, 40) : "",
    isBooking && snap.subject ? "Subject: " + clip(snap.subject, 100) : "",
    snap.page ? "Page: " + clip(snap.page, 200) : "",
  ].filter(Boolean);
  return lines.join("\n");
}

export function upsertRachelNote(chat, snap, now, newId) {
  if (!snap || !snap.sid) return Array.isArray(chat) ? chat : [];
  const body = rachelNoteBody(snap);
  const h = Array.isArray(chat) ? chat.slice() : [];
  let at = -1;
  for (let i = h.length - 1; i >= 0 && i >= h.length - 150; i--) if (h[i] && h[i].kind === WATCH_KIND && h[i].sid === snap.sid) { at = i; break; }
  if (at >= 0 && h[at].sig === body) return chat;
  const head = (snap.kind === "booking" ? "📅" : "💬") + " Rachel chat (" + timeLabel(now) + ")";
  const entry = { id: newId, at: new Date(now).toISOString(), role: "assistant", kind: WATCH_KIND, from: "rachel", ev: "rachel", sid: snap.sid, sig: body, text: head + "\n" + body };
  if (at >= 0) h.splice(at, 1);
  h.push(entry);
  return h.slice(-500);
}

// Tania, Dec 26 2026: every Yes/No on the $399 banners, with who answered. Its own sid ("comp-...") so the visitor note never replaces it.
export function upsertComplianceNote(chat, r, now, newId) {
  const h = Array.isArray(chat) ? chat.slice() : [];
  const text = [
    "📋 Sentinel DIY: compliance banners " + (r.answer === "yes" ? "YES ($399)" : "NO") + " (" + timeLabel(now) + ")",
    "Company: " + (clip(r.company, 120) || "not given"),
    "Name: " + (clip(r.name, 120) || "not given"),
    "Email: " + (clip(r.email, 120) || "not given"),
    "Phone: " + (clip(r.phone, 40) || "not given"),
    "Asked: " + clip(r.question, 200),
    "Answered: " + r.answeredAt
  ].join("\n");
  h.push({ id: newId, at: new Date(now).toISOString(), role: "assistant", kind: WATCH_KIND, from: "sentinell", ev: "compliance", sid: "comp-" + r.sessionId, text });
  return h.slice(-500);
}

// Tania, Dec 15 2026: "add her also on sentinel to find out people that interact with her" -- Rosie
// (video/ad/blog/slide content demo, diy-starter/index.html) gets the same Dispatch-chat visibility
// Sentinel, the compliance checker and Rachel already have, so Tania can see real visitor activity
// even while Rosie has no price and isn't announced to the public yet.
export function rosieNoteBody(snap) {
  const lines = [
    "Status: " + (snap.leadQueued ? "FINISHED -- lead queued in WorkPilot" : (snap.messages || 0) >= 1 ? "Chatting" : "Just opened"),
    "Language: " + (LANGS[snap.lang] || "English") + " · " + (snap.messages || 0) + " message" + (snap.messages === 1 ? "" : "s") + " so far",
    snap.business ? "Business mentioned: " + clip(snap.business, 120) : "",
    snap.firstMessage ? "First thing they said: \"" + clip(snap.firstMessage, 140) + "\"" : "",
    snap.leadQueued && (snap.phone || snap.email) ? "Contact: " + [clip(snap.phone, 40), clip(snap.email, 120)].filter(Boolean).join(" · ") : ""
  ].filter(Boolean);
  return lines.join("\n");
}

export function upsertRosieNote(chat, snap, now, newId) {
  if (!snap || !snap.sid) return Array.isArray(chat) ? chat : [];
  const body = rosieNoteBody(snap);
  const h = Array.isArray(chat) ? chat.slice() : [];
  let at = -1;
  for (let i = h.length - 1; i >= 0 && i >= h.length - 150; i--) if (h[i] && h[i].kind === WATCH_KIND && h[i].sid === snap.sid && h[i].from === "rosie") { at = i; break; }
  if (at >= 0 && h[at].sig === body) return chat;
  const head = (snap.leadQueued ? "✅" : "🟢") + " Rosie visitor (" + timeLabel(now) + ")";
  const entry = { id: newId, at: new Date(now).toISOString(), role: "assistant", kind: WATCH_KIND, from: "rosie", ev: "session", sid: snap.sid, sig: body, text: head + "\n" + body };
  if (at >= 0) h.splice(at, 1);
  h.push(entry);
  return h.slice(-500);
}

// Tania, Dec 15 2026: "if they come across hiccups or issues i want them to tell mariska so mariska
// can notify sentinel in studio" -- when a public bot's AI call fails, drop a handoff into Mariska's
// own WorkPilot chat (same shape every other agent-to-agent handoff already uses) so she can loop in
// Sentinel to diagnose. Fires every time, including Tania's own testing -- a real AI failure is
// exactly the kind of thing worth catching during a test, not noise to suppress.
import { addMessages } from "./team.mjs";
export async function notifyMariskaOfHiccup(botKey, botLabel, detail) {
  try {
    const t = new Date().toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }) + " PT";
    const why = String(detail || "the AI did not respond").slice(0, 200);
    await addMessages("mariska", [{ role: "user", kind: "handoff", from: botKey, text: "⚠️ " + botLabel + " couldn't answer a visitor just now (" + t + "): " + why + ". Please let Sentinel know in Studio so he can diagnose it." }]);
  } catch (e) { /* a missed escalation must never break the visitor's chat */ }
}
