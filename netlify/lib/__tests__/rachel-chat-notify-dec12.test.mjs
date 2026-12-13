// Tania, Dec 12 2026: "did you check to make sure that dispatch will be able to give me notification when someone
// interact with sentinel when someone interact with rachel on all 3 websites and ads.webswanmedia and when someone
// complete the cookie/ada tester on digital solutions?" Checked -- Rachel never notified Dispatch at all, on any
// site. This test locks the fix: a presence-only ping for plain chat (never what they typed, per rachel-bot.js's
// own documented privacy promise) and a full ping for the booking form (which already emails Tania their typed
// name/business/phone via Formspree, so carrying it to Dispatch too breaks no promise).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { rachelNoteBody, upsertRachelNote, WATCH_KIND } from "../sentinell-watch.mjs";

const read = (rel) => { try { return fs.readFileSync(new URL(rel, import.meta.url), "utf8"); } catch (e) { return null; } };
const bot = read("../../../rachel-bot/rachel-bot.js");
const ping = read("../../functions/rachel-chat-ping.mjs");
const wp = read("../../../../daily-task/index.html");
const skipBot = bot ? false : "rachel-bot.js not checked out";
const skipWp = wp ? false : "WorkPilot not checked out beside this repo";

test("rachel-bot.js pings Dispatch once per visit on a plain chat, and NEVER sends what they typed", { skip: skipBot }, () => {
  assert.match(bot, /nothing typed is sent anywhere/i, "the file's own privacy promise must still be there");
  assert.match(bot, /rachel-chat-ping/, "it must actually call home now -- it never did");
  assert.match(bot, /keepalive: true/, "fire-and-forget");
  assert.match(bot, /\.catch\(function \(\) \{\}\)/, "a failed ping is silent; her chat still works");
  // The chat ping call site itself must carry only kind:'chat' -- no text/question field anywhere near it.
  const chatCallIdx = bot.indexOf("pingDispatch({ kind: 'chat' })");
  assert.ok(chatCallIdx > -1, "the chat ping call must exist exactly as a bare { kind: 'chat' }");
  const askFn = bot.slice(bot.indexOf("function ask(text) {"), bot.indexOf("function ask(text) {") + 400);
  assert.match(askFn, /chatPinged/, "it must only fire once per visit, not once per message");
  // pingDispatch's own body-building line must never include the visitor's message text.
  assert.match(bot, /var body = Object\.assign\(\{ sid: RVID, brand: BRAND, page: location\.href \}, extra \|\| \{\}\);/, "only site/page identifiers plus whatever the caller explicitly passed, never the typed text itself");
});

test("the booking form pings Dispatch with what the visitor already chose to send Tania", { skip: skipBot }, () => {
  const bookCallIdx = bot.indexOf("pingDispatch({ kind: 'booking'");
  assert.ok(bookCallIdx > -1, "the booking ping must exist");
  const around = bot.slice(bookCallIdx - 20, bookCallIdx + 150);
  assert.match(around, /name: body\.name, business: body\.business, phone: body\.phone, subject: body\.subject/, "must carry the real submitted fields");
  // Must fire only after the Formspree submission actually succeeded (inside the .then, after submitted = true).
  const thenIdx = bot.indexOf(".then(function (r)");
  assert.ok(thenIdx > -1 && thenIdx < bookCallIdx, "the booking ping must come after the success handler starts");
});

test("rachel-chat-ping.mjs is locked to her 3 sites, capped, and keeps the chat/booking split", () => {
  assert.ok(ping, "the function must exist");
  for (const origin of ["https://webswandigitalsolutions.com", "https://thewebswan.com", "https://ads.webswanmedianetwork.com", "https://taniad2169.github.io"]) {
    assert.ok(ping.includes('"' + origin + '"'), origin + " must be an allowed origin");
  }
  assert.match(ping, /if \(!ORIGINS\.includes\(o\)\) return reply\(403/, "anything else is refused");
  assert.match(ping, /if \(t\.length > 1200\) return reply\(413/, "a body cap");
  assert.match(ping, /if \(n >= 30\) return reply\(200, \{ ok: true \}, o\);/, "a per-connection cap that cannot flood Dispatch");
  assert.match(ping, /kind === "chat"/, "a chat ping must self-update one note per visitor per day");
  assert.match(ping, /"rachel-book-" \+ crypto\.randomBytes/, "a booking ping must be its own distinct note every time, never merged with another lead");
  assert.match(ping, /upsertRachelNote/, "it writes the note Dispatch's dot counts");
  // The chat branch (the ternary's else-arm, exactly the literal below) must never read name/business/phone/subject.
  assert.match(ping, /: \{ sid, kind, brand, page \};/, "the chat-kind snapshot must be bare -- sid/kind/brand/page only");
});

test("rachelNoteBody never reveals who they are for a plain chat, only for a booking", () => {
  const chatBody = rachelNoteBody({ kind: "chat", brand: "WebSwan Digital Solutions", page: "https://webswandigitalsolutions.com/" });
  assert.match(chatBody, /Opened Rachel and started chatting/);
  assert.ok(!/Who:|Phone:|Subject:/.test(chatBody), "a chat note must carry no name/phone/subject, even if a caller accidentally passed some");
  const bookBody = rachelNoteBody({ kind: "booking", brand: "WebSwan Media Network", who: "Jane Doe -- Doe Law", phone: "(555) 123-4567", subject: "Pricing" });
  assert.match(bookBody, /They asked Rachel to book an appointment with Tania/);
  assert.match(bookBody, /Jane Doe -- Doe Law/);
  assert.match(bookBody, /\(555\) 123-4567/);
  assert.match(bookBody, /Pricing/);
});

test("upsertRachelNote self-updates one note per visitor per day and uses Dispatch's own watch kind", () => {
  const snap = { sid: "rachel-abc123", kind: "chat", brand: "The WebSwan", page: "https://thewebswan.com/" };
  let chat = upsertRachelNote([], snap, Date.now(), "id1");
  assert.equal(chat.length, 1);
  assert.equal(chat[0].kind, WATCH_KIND);
  const again = upsertRachelNote(chat, snap, Date.now() + 1000, "id2");
  assert.equal(again, chat, "an identical snapshot must not add a second note or re-light the dot");
  assert.equal(again.length, 1);
});

test("Dispatch's own dot already counts this watch kind -- no change needed there", { skip: skipWp }, () => {
  assert.match(wp, /function dispatchCheckNew/, "the function must exist");
  const kindsLine = wp.split("\n").find((l) => l.includes("const DISPATCH_KINDS"));
  assert.ok(kindsLine, "DISPATCH_KINDS must exist");
  assert.ok(kindsLine.includes("'sentinell-watch'"), "sentinell-watch (Rachel's watch kind) must already be in DISPATCH_KINDS -- Rachel's note needs no further wiring to light the dot");
});
