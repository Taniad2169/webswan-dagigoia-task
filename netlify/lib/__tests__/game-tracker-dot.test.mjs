// Dec 9 2026: Dispatch's green dot for game/quiz activity (WorkPilot side). Runs the real dispatchCheckNew from the
// WorkPilot page against a fake team function, so the "when does the dot light" rules are checked, not assumed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

let html = null;
try { html = fs.readFileSync(new URL("../../../../daily-task/index.html", import.meta.url), "utf8"); } catch (e) { /* Pages repo not checked out beside this one */ }
const skip = html ? false : "WorkPilot page not checked out next to this repo";

function runCheck({ messages, seenId, panelOpen = false, loggedIn = true, ok = true }) {
  const src = html.match(/async function dispatchCheckNew\(\) \{[\s\S]*?\n            \}\n/)[0];
  const dot = { style: { display: "none" } };
  const window = { wpActive: () => true, wpGmail: { idToken: async () => (loggedIn ? "tok" : "") } };
  const document = { getElementById: (id) => (id === "dispatchOverlay" ? (panelOpen ? {} : null) : id === "dispatchDot" ? dot : null) };
  const fetch = async (url, o) => { assert.match(url, /functions\/team$/); assert.deepEqual(JSON.parse(o.body), { action: "history", agent: "dispatch" }); return { ok, json: async () => ({ messages, seenId }) }; };
  const fn = new Function("window", "document", "fetch", src + "\nreturn dispatchCheckNew;")(window, document, fetch);
  return fn().then(() => dot.style.display);
}
const m = (id, kind, role = "assistant") => ({ id, kind, role, text: "x" });

test("dot: lights only for a game-tracker note newer than what she last saw", { skip }, async () => {
  assert.equal(await runCheck({ messages: [], seenId: "" }), "none", "nothing yet");
  assert.equal(await runCheck({ messages: [m("a"), m("b")], seenId: "b" }), "none", "no tracker note at all");
  assert.equal(await runCheck({ messages: [m("a"), m("t", "game-tracker")], seenId: "" }), "block", "first ever note, nothing seen yet");
  assert.equal(await runCheck({ messages: [m("a"), m("t", "game-tracker")], seenId: "t" }), "none", "she already saw this note");
  assert.equal(await runCheck({ messages: [m("t", "game-tracker"), m("r")], seenId: "r" }), "none", "note is older than the last thing seen");
  assert.equal(await runCheck({ messages: [m("t2", "game-tracker")], seenId: "t" }), "block", "the same note was updated (new id): lights again");
  assert.equal(await runCheck({ messages: [m("t", "game-tracker"), m("r"), m("t3", "game-tracker")], seenId: "r" }), "block", "a newer note after her last read");
});

test("dot: untouched when her panel is open, when signed out, or when the call fails", { skip }, async () => {
  assert.equal(await runCheck({ messages: [m("t", "game-tracker")], seenId: "", panelOpen: true }), "none");
  assert.equal(await runCheck({ messages: [m("t", "game-tracker")], seenId: "", loggedIn: false }), "none");
  assert.equal(await runCheck({ messages: [m("t", "game-tracker")], seenId: "", ok: false }), "none");
});

test("wiring: dot on his button, checked on open and on return, cleared and marked seen when his panel opens; no timer", { skip }, () => {
  assert.match(html, /id="dispatchDot"/);
  assert.match(html, /setTimeout\(dispatchCheckNew, 6000\)/);
  assert.match(html, /dispatchCheckNew\(\); \} catch \(e\) \{\}\n            \};/, "also runs in wpPollCatchUp");
  assert.match(html, /dispatchLoadHistory\(\);\n\s+dispatchMarkSeenOnOpen\(\);/);
  assert.match(html, /action: 'mark_seen', agent: 'dispatch'/);
  assert.ok(!/setInterval\([^)]*dispatchCheckNew/.test(html), "no recurring timer (Dec 1 credit rule)");
});
