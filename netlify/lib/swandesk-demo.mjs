// SwanDesk AI demo tracker, Dec 17 2026. Tania: "link that to dispatch the moment someone start their demo to give us notification".
// The demo page pings once per open. This starts the 7-day free trial clock on the FIRST open, tells Dispatch (same chat note
// kind the Sentinel/game notes use, so WorkPilot's existing green dot counts it), and never stores a name, email, IP or cookie.
import { WATCH_KIND } from "./sentinell-watch.mjs";

export const TRIAL_DAYS = 7;
// Demo links Tania has sent out. A label only ever appears in Dispatch's note; visitors never see it.
export const DEMO_LABELS = { lqfD1UuG: "Dr. Dastine, RW Family Practice", eyLBD_cN: "Dominique, The Eez Co." };
const ID_OK = /^[A-Za-z0-9_-]{4,40}$/;
const THROTTLE_MS = 30 * 60 * 1000; // a re-open inside 30 minutes only bumps the count quietly
const pt = (ms) => new Date(ms).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT";

// Tania, Dec 21 2026: Dr. Darsine could not start yet, so her trial gets 2 extra days and ends Thu Dec 31 at 11:59 PM Pacific
// no matter when she first opens it. Only a link listed here is changed; every other link keeps the plain 7 days.
export const TRIAL_ENDS = { lqfD1UuG: Date.parse("2026-12-31T23:59:00-08:00"), eyLBD_cN: Date.parse("2027-01-05T23:59:00-08:00") }; // eyLBD_cN: Dec 28 2026, ends Tue Jan 5

export function trialStatus(rec, now, id) {
  const end = (id && TRIAL_ENDS[id]) || rec.first + TRIAL_DAYS * 86400000;
  const left = Math.max(0, Math.ceil((end - now) / 86400000));
  return { endsAt: new Date(end).toISOString(), daysLeft: left, expired: now >= end };
}

export function demoNote(id, rec, now, kind) {
  const who = DEMO_LABELS[id] || "an unlabelled demo link (" + id + ")";
  const st = trialStatus(rec, now, id);
  if (kind === "start") return "🟢 SwanDesk AI demo STARTED — " + who + " (" + pt(now) + ")\n" + (TRIAL_ENDS[id] ? "Extended free trial (Tania moved the end date) runs until " : "7-day free trial starts now and ends ") + pt(Date.parse(st.endsAt)) + ".";
  return "🔁 SwanDesk AI demo opened again — " + who + " (" + pt(now) + ")\nOpen #" + rec.opens + " · " + (st.expired ? "free trial has ENDED" : st.daysLeft + " day" + (st.daysLeft === 1 ? "" : "s") + " left");
}

// io: { getRec(id), setRec(id, rec), getChat(), setChat(arr) }
export async function handleDemoPing(b, now, io, newId) {
  const id = b && typeof b.id === "string" ? b.id : "";
  if (!ID_OK.test(id)) return { status: 400, body: { ok: false } };
  const rec = (await io.getRec(id)) || { first: now, last: 0, opens: 0, noted: 0 };
  const isNew = rec.opens === 0;
  rec.opens++;
  const loud = isNew || now - (rec.noted || 0) >= THROTTLE_MS;
  rec.last = now;
  if (loud) rec.noted = now;
  await io.setRec(id, rec);
  const st = trialStatus(rec, now, id);
  if (loud) {
    try {
      const chat = (await io.getChat()) || [];
      const h = Array.isArray(chat) ? chat.slice() : [];
      h.push({ id: newId, at: new Date(now).toISOString(), role: "assistant", kind: WATCH_KIND, from: "swandesk-demo", ev: "demo", sid: id,
        text: demoNote(id, rec, now, isNew ? "start" : "again") });
      await io.setChat(h.slice(-500));
    } catch (e) { /* the note is a courtesy; never fail the visitor's page */ }
  }
  return { status: 200, body: Object.assign({ ok: true, firstOpen: isNew }, st) };
}
