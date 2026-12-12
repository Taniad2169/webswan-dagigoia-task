// Dec 12 2026 (Tania: "find out why dispatch is not updating me on sentinel diy i am supposed to get a green tag on
// his button for sentinel diy and the webswan games"). Two separate causes, so two sets of checks here:
//
//  1. WebSwan Games: the three pages in the WebSwan-Games repo never pinged at all, so nothing could ever reach
//     Dispatch. They ping now -- and a game id that is NOT in GAME_NAMES has its game_win silently DROPPED by
//     cleanEvent, which is the trap this file exists to keep shut.
//  2. Sentinel DIY: its leads arrive on their own Blobs queue and never pass through Dispatch's chat, so reading
//     his history could never light his dot for them. WorkPilot now carries a local flag instead.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanEvent, GAME_NAMES, applyEvent, noticeText, blankState } from "../game-tracker.mjs";
import { WATCH_KIND } from "../sentinell-watch.mjs";
import { PAYMENT_KIND } from "../payment-watch.mjs";

const read = (rel) => { try { return fs.readFileSync(new URL(rel, import.meta.url), "utf8"); } catch (e) { return null; } };
const wp = read("../../../../daily-task/index.html");
const games = { "index.html": read("../../../../webswan-games/index.html"),
                "swan-game.html": read("../../../../webswan-games/swan-game.html"),
                "bra-spa.html": read("../../../../webswan-games/bra-spa.html") };

const NEW_GAMES = ["sky-dream", "sliding-puzzle", "language-quest"];

test("the three WebSwan-Games ids are registered, so game_win is not dropped", () => {
  for (const g of NEW_GAMES) {
    assert.ok(GAME_NAMES[g], g + " must be in GAME_NAMES or its game_win is thrown away");
    assert.deepEqual(cleanEvent({ event: "game_win", game: g, level: 1 }), { event: "game_win", game: g, level: 1 }, g + " game_win survives cleanEvent");
    assert.deepEqual(cleanEvent({ event: "game_open", game: g }), { event: "game_open", game: g }, g + " game_open survives cleanEvent");
  }
});

test("an UNregistered game id still has its game_win dropped (the guard that caught this)", () => {
  assert.equal(cleanEvent({ event: "game_win", game: "not-a-real-game", level: 1 }), null);
  // game_open is laxer by design: it still counts, just without a name.
  assert.deepEqual(cleanEvent({ event: "game_open", game: "not-a-real-game" }), { event: "game_open" });
});

test("the original three games still work (no regression)", () => {
  for (const g of ["webswan", "swandesk", "sentinel"]) {
    assert.ok(GAME_NAMES[g], g + " must not have been dropped from GAME_NAMES");
    assert.deepEqual(cleanEvent({ event: "game_win", game: g, level: 2 }), { event: "game_win", game: g, level: 2 });
  }
});

test("a new game's win reaches Dispatch's note with a readable name", () => {
  const now = Date.parse("2026-12-12T20:00:00Z");
  let st = blankState();
  st = applyEvent(st, cleanEvent({ event: "game_win", game: "sliding-puzzle", level: 1 }), now).state;
  const txt = noticeText(st, now);
  assert.match(txt, /Retro Sliding Puzzle 1/, "the win is named in his note, not blank");
  assert.ok(!/undefined/.test(txt), "no 'undefined' leaking into what she reads");
});

test("all three games pages ping, from the real site only", { skip: Object.values(games).every(Boolean) ? false : "WebSwan-Games not checked out beside this repo" }, () => {
  for (const [name, src] of Object.entries(games)) {
    assert.match(src, /functions\/game-ping/, name + " must call game-ping");
    assert.match(src, /if \(location\.hostname !== "taniad2169\.github\.io"\) return;/, name + " must only ping from the live site");
    assert.match(src, /event: "game_open"/, name + " must ping when it opens");
    const ids = [...src.matchAll(/game: "([a-z-]+)"/g)].map((m) => m[1]);
    assert.ok(ids.length, name + " must name its game");
    for (const id of ids) assert.ok(GAME_NAMES[id], name + " pings unknown game id '" + id + "'");
    // Count-only: the tracker must never be handed a visitor's identity from these pages.
    for (const bad of [/wsGamePing\([^)]*email/, /wsGamePing\([^)]*\bname\b/, /wsGamePing\([^)]*phone/]) {
      assert.ok(!bad.test(src), name + " must stay count-only (no personal detail in the ping)");
    }
  }
});

test("WorkPilot: a Sentinel DIY lead sets the flag, opening Dispatch clears it", { skip: wp ? false : "WorkPilot not checked out beside this repo" }, () => {
  assert.match(wp, /const DISPATCH_PENDING_KEY = 'wp_dispatch_pending';/, "the flag must exist");
  // The DIY queue must raise it.
  assert.match(wp, /Sentinel: ' \+ applied[\s\S]{0,200}window\.dispatchSetPending\('sentinel-diy'\)/,
    "pollSentinelDiyQueue must set the flag when it actually applies a lead");
  // Opening his panel must clear it, or the dot would never go out.
  assert.match(wp, /dispatchClearPending\(\);\n\s+const dot = document\.getElementById\('dispatchDot'\); if \(dot\) dot\.style\.display = 'none';/,
    "dispatchMarkSeenOnOpen must clear the flag");
  // It must be painted without a network call, so an overnight lead shows up on reload.
  assert.match(wp, /setTimeout\(dispatchPaintDot, 1200\)/, "the flag must be painted on load");
  // And it must be read defensively, so it can never take the game-tracker dot down with it.
  assert.match(wp, /let diyPending = false; try \{ diyPending = dispatchPending\(\); \} catch \(e\) \{\}/,
    "the flag must be read inside its own try/catch");
  assert.match(wp, /const unread = diyPending \|\| msgs\.some\(\(m, i\) => DISPATCH_KINDS\.includes\(m\.kind\) && i > si\);/,
    "the dot is the OR of the DIY flag and any note kind he is sent");
  // Still no recurring timer -- the Dec 1 credit rule.
  assert.ok(!/setInterval\([^)]*dispatchPaintDot/.test(wp), "no timer on the paint (Dec 1 credit rule)");
});

test("the dot's kind list covers every writer into Dispatch's chat", { skip: wp ? false : "WorkPilot not checked out beside this repo" }, () => {
  const m = wp.match(/const DISPATCH_KINDS = \[([^\]]*)\];/);
  assert.ok(m, "DISPATCH_KINDS must exist in WorkPilot");
  const listed = m[1].split(",").map((x) => x.trim().replace(/^'|'$/g, "")).filter(Boolean);
  // These are read from the real modules, so renaming a kind breaks this test instead of the green dot.
  const required = { "game-tracker": "games + quiz activity", "game-claim": "a quiz winner's claim",
                     [WATCH_KIND]: "a Sentinel DIY visitor", [PAYMENT_KIND]: "a payment landing" };
  for (const [kind, why] of Object.entries(required)) {
    assert.ok(listed.includes(kind), "the dot must count '" + kind + "' (" + why + ") -- it is written into chat-dispatch");
  }
  assert.equal(WATCH_KIND, "sentinell-watch", "if this changed, update DISPATCH_KINDS in WorkPilot");
  assert.equal(PAYMENT_KIND, "payment-watch", "if this changed, update DISPATCH_KINDS in WorkPilot");
});

// The proof Tania actually asked for: run the REAL dispatchCheckNew out of the page and show that a Sentinel DIY
// visitor note, a quiz claim and a payment each light his green dot -- which none of them did before tonight.
function runDot({ messages, seenId }) {
  const src = wp.match(/async function dispatchCheckNew\(\) \{[\s\S]*?\n            \}\n/)[0];
  const dot = { style: { display: "none" } };
  const window = { wpActive: () => true, wpGmail: { idToken: async () => "tok" } };
  const document = { getElementById: (id) => (id === "dispatchDot" ? dot : null) };
  const fetch = async () => ({ ok: true, json: async () => ({ messages, seenId }) });
  const fn = new Function("window", "document", "fetch", src + "\nreturn dispatchCheckNew;")(window, document, fetch);
  return fn().then(() => dot.style.display);
}
const note = (id, kind) => ({ id, kind, role: "assistant", text: "x" });

test("Sentinel DIY, quiz claims and payments all light his dot now", { skip: wp ? false : "WorkPilot not checked out beside this repo" }, async () => {
  // The three that were silently ignored before.
  assert.equal(await runDot({ messages: [note("s1", WATCH_KIND)], seenId: "" }), "block", "a Sentinel DIY visitor note lights it");
  assert.equal(await runDot({ messages: [note("c1", "game-claim")], seenId: "" }), "block", "a quiz winner's claim lights it");
  assert.equal(await runDot({ messages: [note("p1", PAYMENT_KIND)], seenId: "" }), "block", "a payment lights it");
  // The one that already worked, still works.
  assert.equal(await runDot({ messages: [note("g1", "game-tracker")], seenId: "" }), "block", "game activity still lights it");
  // And it still goes out properly once she has seen them.
  assert.equal(await runDot({ messages: [note("s1", WATCH_KIND)], seenId: "s1" }), "none", "already seen -> no dot");
  assert.equal(await runDot({ messages: [note("s1", WATCH_KIND), note("r1", "chat")], seenId: "r1" }), "none", "older than her last read -> no dot");
  // Her own chat messages to him must never light his own button.
  assert.equal(await runDot({ messages: [note("u1", undefined), note("u2", "chat")], seenId: "" }), "none", "ordinary chat does not light it");
});

// The DIY flag itself, run for real against a fake localStorage: it has to survive a reload (a lead landing at 2am
// must still show a dot in the morning -- the toast never did) and it must not throw where storage is blocked.
function loadFlagHelpers(storage) {
  const start = wp.indexOf("const DISPATCH_PENDING_KEY");
  const endMark = "window.dispatchSetPending = dispatchSetPending;";
  const end = wp.indexOf(endMark);
  assert.ok(start >= 0 && end > start, "the flag helpers must be findable in the page");
  const src = wp.slice(start, end + endMark.length);
  const dot = { style: { display: "none" } };
  const api = new Function("localStorage", "document", "window", "dot",
    src + "\nreturn { dispatchPending, dispatchClearPending, dispatchPaintDot, dispatchSetPending };")(
    storage, { getElementById: (id) => (id === "dispatchDot" ? dot : null) }, {}, dot);
  return { api, dot };
}
const fakeStorage = (store) => ({
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; }
});

test("the DIY flag survives a reload and clears when she opens him", { skip: wp ? false : "WorkPilot not checked out beside this repo" }, () => {
  const store = {};
  let { api, dot } = loadFlagHelpers(fakeStorage(store));
  assert.equal(api.dispatchPending(), false, "nothing pending on a fresh install");
  api.dispatchPaintDot();
  assert.equal(dot.style.display, "none", "no dot when nothing is pending");

  api.dispatchSetPending("sentinel-diy");
  assert.equal(store["wp_dispatch_pending"], "sentinel-diy", "the flag is written where a reload will find it");
  assert.equal(dot.style.display, "block", "the dot turns on the moment the lead lands");

  // She closes the laptop and opens WorkPilot again in the morning: fresh page, same storage.
  ({ api, dot } = loadFlagHelpers(fakeStorage(store)));
  api.dispatchPaintDot();
  assert.equal(dot.style.display, "block", "an overnight DIY lead still shows its dot after a reload");

  // She opens Dispatch.
  api.dispatchClearPending();
  assert.equal(api.dispatchPending(), false, "opening him clears it");
  ({ api, dot } = loadFlagHelpers(fakeStorage(store)));
  api.dispatchPaintDot();
  assert.equal(dot.style.display, "none", "and it stays off on later reloads");
});

test("the DIY flag cannot break WorkPilot where storage is blocked", { skip: wp ? false : "WorkPilot not checked out beside this repo" }, () => {
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
  const { api } = loadFlagHelpers(blocked);
  assert.equal(api.dispatchPending(), false, "reads false instead of throwing (private mode, storage off)");
  api.dispatchSetPending("sentinel-diy");  // must not throw
  api.dispatchPaintDot();
  api.dispatchClearPending();
});
