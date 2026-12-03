// Visitor-chat privacy (Tania, Dec 1 2026, her exact ask):
//   "make sure all my chatbot on websites sentinel ads database etc are not holding any personal
//    information not leaking information to third party pixel any time a viewer connect/talk/chat
//    with them nothing is kept -- the only thing i need you to do boo i need to know when people
//    actually talk to them questions they asked no need for name of viewer just so i have a number
//    of people actually communicating with them"
//
// So: two jobs, and they pull in opposite directions unless the personal part is removed BEFORE
// anything is written down. That is what this file does.
//
//   1. SCRUB  -- strip anything that identifies a person out of a visitor's message.
//   2. COUNT  -- keep only a running count plus the scrubbed questions, so Tania can see how many
//                people are really talking to her bots and what they ask, and nothing more.
//
// Nothing here stores an IP address, a session id, a browser fingerprint, a name, an email, or a
// phone number. The stored question carries a DATE only (no clock time), so two questions from the
// same visitor can't be stitched back together into one person's visit.
//
// NOTE on Sentinell DIY specifically: that bot legitimately COLLECTS a phone/email, because it has
// to send the finished landing page to the buyer -- that is the product, not tracking. This file
// does not touch that flow. What it does is (a) keep the contact details out of the question log
// entirely, and (b) give the abandoned sessions an expiry (see purgeOldSessions), so someone who
// started a chat and walked away does not sit in storage forever.

const MAX_QUESTIONS = 500;      // rolling window; oldest fall off
const MAX_Q_CHARS = 300;

// Order matters: the widest patterns (emails) run before the narrower digit ones, so an email
// containing digits is removed whole rather than half-redacted.
export function scrubPII(text) {
  let t = String(text == null ? "" : text);
  t = t.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[email]");
  // Two shapes, because a leading "(" is not a word boundary and \b would skip "(415) 877-0687" entirely.
  t = t.replace(/(?:\+?1[\s.-]?)?\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}/g, "[phone]");
  t = t.replace(/\b(?:\+?1[\s.-]?)?\d{3}[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[phone]");
  // Self-introductions. Only redacts when the words after the phrase are Capitalised (a likely proper
  // name), so "I am looking for a website" is left alone but "my name is John Smith" is not.
  t = t.replace(/\b([Mm]y name is|[Tt]his is|[Ii]'m|[Ii] am)\s+([A-Z][a-z]{1,15}(?:\s+[A-Z][a-z]{1,15})?)/g, "$1 [name]");
  t = t.replace(/\b(?:\d[ -]*?){13,19}\b/g, "[number]");                    // card-length digit runs
  t = t.replace(/\b\d{3}-?\d{2}-?\d{4}\b/g, "[number]");                     // SSN shape
  t = t.replace(/\b\d{1,5}\s+[A-Za-z0-9.'-]+(?:\s+[A-Za-z0-9.'-]+){0,3}\s+(?:st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|ct|court|pl|place|ter|terrace|cir|circle|pkwy|parkway|hwy|highway|suite|ste|apt|unit)\b\.?/gi, "[address]");
  t = t.replace(/\bhttps?:\/\/\S+/gi, "[link]");                             // a link can identify a person's own site
  t = t.replace(/\s+/g, " ").trim();
  return t.slice(0, MAX_Q_CHARS);
}

// True when, after scrubbing, there is still a real question worth showing Tania. Filters out
// one-word answers ("yes", "blue") that are just the visitor filling in a form field.
function worthLogging(scrubbed) {
  if (scrubbed.length < 12) return false;
  return scrubbed.split(" ").length >= 3;
}

// Record that a visitor said something to one of the bots. Best-effort by design: a logging hiccup
// must never break, slow or fail the visitor's actual conversation, so every path swallows errors.
export async function logVisitorMessage(store, botKey, text) {
  try {
    const bot = String(botKey || "bot").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40) || "bot";
    const scrubbed = scrubPII(text);

    const countKey = "chat-counts";
    const counts = (await store.get(countKey, { type: "json" })) || {};
    counts[bot] = (counts[bot] || 0) + 1;
    counts.updatedAt = new Date().toISOString();
    await store.setJSON(countKey, counts);

    if (!worthLogging(scrubbed)) return;
    const qKey = "chat-questions";
    const list = (await store.get(qKey, { type: "json" })) || [];
    list.push({ bot, q: scrubbed, on: new Date().toISOString().slice(0, 10) }); // DATE only -- no clock time, no id
    await store.setJSON(qKey, list.slice(-MAX_QUESTIONS));
  } catch (e) { /* never let analytics break a conversation */ }
}

export async function readChatStats(store) {
  const counts = (await store.get("chat-counts", { type: "json" })) || {};
  const questions = (await store.get("chat-questions", { type: "json" })) || [];
  return { counts, questions: questions.slice().reverse() }; // newest first
}

// Abandoned-session expiry. A visitor who starts a Sentinell DIY chat and walks away leaves a
// session holding whatever they typed, including a phone or email they'd already given. Those have
// no business value and should not live forever, so anything older than `days` that never converted
// (no payment, no lead queued) is deleted outright. Converted sessions are left alone -- by then the
// buyer is a real customer with a real lead record in WorkPilot, which is the proper home for it.
// Throttled to once every 24h via a stored marker, so it costs no extra scheduled invocations.
export async function purgeOldSessions(store, { prefix = "sess/", days = 90, keepIf } = {}) {
  try {
    const markKey = "last-session-purge";
    const last = await store.get(markKey, { type: "json" }).catch(() => null);
    if (last && last.at && Date.now() - Date.parse(last.at) < 24 * 3600e3) return { skipped: true };
    await store.setJSON(markKey, { at: new Date().toISOString() });

    const cutoff = Date.now() - days * 24 * 3600e3;
    let removed = 0, kept = 0;
    const { blobs } = await store.list({ prefix });
    for (const b of (blobs || [])) {
      const s = await store.get(b.key, { type: "json" }).catch(() => null);
      if (!s) continue;
      const converted = !!(s.approved || s.leadQueued || (s.payLink && s.payLink.paid));
      const exempt = converted || (typeof keepIf === "function" && !!keepIf(s));
      const when = Date.parse(s.updatedAt || s.createdAt || "") || 0;
      if (!exempt && when && when < cutoff) { await store.delete(b.key).catch(() => {}); removed++; }
      else kept++;
    }
    return { removed, kept };
  } catch (e) { return { error: String((e && e.message) || e).slice(0, 120) }; }
}
