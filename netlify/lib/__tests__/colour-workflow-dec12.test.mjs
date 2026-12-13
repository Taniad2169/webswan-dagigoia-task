// Tania, Dec 12 2026, her colour workflow in her own words:
//   "sebastien gets the lavendar leads pushed to eva / eva add the email to my draft the lead turns light grey /
//    i send the emails i put a done check mark / rebecca knows to call for jonathans appointments / jonathan
//    appointments are set it turns light green / jonathan makes the calls interested to talk to me turn orange hot
//    fire lead / dark grey couldn't set appointment for what ever reason / they all report to mariska"
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (rel) => { try { return fs.readFileSync(new URL(rel, import.meta.url), "utf8"); } catch (e) { return null; } };
const wp = read("../../../../daily-task/index.html");
const cat = read("../../../../daily-task/cookie-ada-test.html");
const team = read("../team.mjs");
const reb = read("../../functions/rebecca-after-call.mjs");
const ping = read("../../functions/compliance-selftest-ping.mjs");
const skipWp = wp ? false : "WorkPilot not checked out beside this repo";

function legend(name) {
  const i = wp.indexOf("const " + name + " = [");
  const start = wp.indexOf("[", i);
  let d = 0, end = start;
  for (let j = start; j < wp.length; j++) { if (wp[j] === "[") d++; if (wp[j] === "]") { d--; if (!d) { end = j + 1; break; } } }
  return Object.fromEntries(eval(wp.slice(start, end)).map(([k, hex, label]) => [k, { hex, label }]));
}

test("both colour legends tell her the SAME story about her workflow colours", { skip: skipWp }, () => {
  const tc = legend("TC_COLORS"), ai = legend("AI_COLOR_LEGEND");
  // Her whole chain, Dec 12 2026: "sebastien gets the lavendar leads pushed to eva / eva add the email to my draft
  // the lead turns light grey / rebecca set the appointment ... light green is his Q to check his calendar and
  // proceed with the calls / orange jonathan spoke to prospects they want to talk to me / dark grey couldn't set
  // appointment". Every one of these must be the same colour AND say the same thing in both views -- before today
  // light grey and light green carried pre-Dec-3 meanings in the AI view, jonsky was cyan there and light green
  // everywhere else, and dark grey had no swatch in that view at all.
  for (const k of ["lavender", "lightgrey", "lightgreen", "orange", "darkgrey"]) {
    assert.ok(tc[k], k + " must be in TC_COLORS");
    assert.ok(ai[k], k + " must be in AI_COLOR_LEGEND");
    assert.equal(tc[k].hex.toLowerCase(), ai[k].hex.toLowerCase(), k + " must be the same colour in both views");
    assert.equal(tc[k].label, ai[k].label, k + " must mean the same thing in both views");
  }
  // Dec 12 2026: "collapse to a single clickable" -- jonsky and lightgreen are ONE stage in her head, so there is
  // now only ONE swatch (lightgreen) in each picker; jonsky is still a tag the system sets automatically (asserted
  // elsewhere) but is no longer a second, visually-identical button for her to click.
  assert.ok(!tc.jonsky, "jonsky must no longer be its own clickable swatch in TC_COLORS -- collapsed into lightgreen");
  assert.ok(!ai.jonsky, "jonsky must no longer be its own clickable swatch in AI_COLOR_LEGEND -- collapsed into lightgreen");
  // And each must say what she says it says.
  assert.match(tc.lavender.label, /Sebastien's queue/);
  assert.match(tc.lightgrey.label, /Eva's draft is in Gmail/i);
  assert.match(tc.lightgreen.label, /Rebecca set the appointment/i);
  assert.match(tc.lightgreen.label, /check his calendar/i);
  assert.match(tc.orange.label, /want to talk to Tania/i);
  assert.match(tc.darkgrey.label, /could not set the appointment/i);
  // No legend may still describe light green as the Gmail-draft colour.
  for (const [n, L] of [["TC_COLORS", tc], ["AI_COLOR_LEGEND", ai]]) {
    assert.ok(!/draft is in Gmail/i.test(L.lightgreen.label), n + " still calls light green the Gmail-draft colour");
  }
});

test("one event, one colour: Eva's draft landing in Gmail is light grey on BOTH paths", { skip: skipWp }, () => {
  // Her own Save-to-Gmail button and the agent-queue confirmation are the same event and must agree.
  assert.match(wp, /try \{ setTmColor\(evaLead\.id, 'lightgrey'\); renderTelemarketingLeads\(\); \} catch \(e\) \{\}/,
    "Eva's Save-to-Gmail must set light grey (it set light green, which is Jonathan's colour)");
  assert.ok(!/setTmColor\(evaLead\.id, 'lightgreen'\)/.test(wp), "nothing may still set light green from Eva's path");
  assert.match(wp, /\} else if \(it\.tag === 'lightgrey'\) \{[\s\S]{0,900}setTmColor\(it\.leadId, 'lightgrey'\)/,
    "the agent-queue path still sets light grey too");
  // Every tag the queue handles must also be in the tmTarget list, or the entry is rejected as "not found in
  // WorkPilot" and returns before its branch ever runs -- which is what happened to jonbooked on first write.
  const tmTargetLine = wp.split("\n").find((l) => l.includes("const tmTarget = ("));
  for (const t of ["script", "approved", "hot", "note", "jonscheduled", "lavender", "lightgrey", "nobook"]) {
    assert.ok(tmTargetLine.includes("it.tag === '" + t + "'"), t + " must be in the tmTarget list or its branch is unreachable for telemarketing leads");
  }
});

test("every stage of her chain has something that actually produces its colour", { skip: skipWp }, () => {
  const produces = {
    lavender: /setTmColor\(l\.id, 'lavender'\)|setOwnLeadColor\(l\.id, 'lavender'\)/,  // Sebastien's queue
    lightgrey: /setTmColor\(it\.leadId, 'lightgrey'\)/,                                   // Eva's draft is in Gmail
    jonsky: /setTmColor\(it\.leadId, 'jonsky'\)/,                                         // appointment with Jonathan
    darkgrey: /setTmColor\(it\.leadId, 'darkgrey'\)/                                      // he could not set it
  };
  for (const [colour, re] of Object.entries(produces)) {
    assert.match(wp, re, "nothing sets " + colour + " -- that stage of her board can never fill");
  }
  assert.match(wp, /it\.tag === 'hot'/, "the hot-lead tag must be handled");
  // lightgreen itself has no automatic writer and is not supposed to: a Jonathan appointment arrives as `jonsky`,
  // which the row renders with the LIGHT GREEN highlight (see the next test). The lightgreen key stays available
  // as a swatch she can set by hand. Asserted so nobody "fixes" this by adding a second writer.
  assert.ok(!/setTmColor\([^)]*'lightgreen'\)/.test(wp),
    "nothing should auto-set the lightgreen key -- Jonathan's appointment is jonsky, rendered light green");
});

test("a Jonathan appointment already shows light green, and says so everywhere", { skip: skipWp }, () => {
  // Tania, Dec 3 2026: "anyone that say yes to schedule with jonathan are light green for him to pick up and
  // verify date and time from his calendar". voice-tools.mjs's book action is where that happens.
  const vt = read("../../functions/voice-tools.mjs");
  assert.match(vt, /tag: "jonscheduled"/, "the booking tool tags the lead");
  assert.match(vt, /setWorkflowStatus\(leadId, "light-green"/, "and advances the central workflow status to light green");
  assert.match(vt, /addMessages\("mariska"/, "and tells Mariska, so her dot lights");
  // The row the lead sits on must actually render light green.
  assert.match(wp, /jonsky: 'lightgreen'/, "a jonsky lead must render with the light-green row highlight");
  assert.match(wp, /\[data-highlight="lightgreen"\] \{ background: #bfe3c4/, "and that highlight must be light green");
});

// ---------------------------------------------------------------- her Dec 12 sequence + the swatch collapse
test("her sequence is the real sort order: dark green, lavender, light grey, orange, yellow, light green, then the rest", { skip: skipWp }, () => {
  // Tania, Dec 12 2026: "the sequence is dark green [...] lavendar [...] under the dark green light grey third
  // orange if any fourth yellow spoke to someone no email fifth light green sixth the others at the bottom
  // towards the footer". Dark green (the `green` key) is pulled into its own always-first group elsewhere in the
  // file, so this test checks the ranking of the rest of the chain, which both TM_RANK (main list) and TC_RANK
  // (Tania's Calls list) must share.
  function rankOf(name) {
    const re = new RegExp("const " + name + " = (\\{[^;]*?\\});");
    const m = wp.match(re);
    assert.ok(m, name + " must exist");
    return eval("(" + m[1] + ")");
  }
  const chain = ["green", "lavender", "lightgrey", "orange", "yellow", "lightgreen"];
  for (const rankName of ["TM_RANK", "TC_RANK"]) {
    const rank = rankOf(rankName);
    for (let i = 1; i < chain.length; i++) {
      assert.ok(rank[chain[i - 1]] > rank[chain[i]],
        rankName + ": " + chain[i - 1] + " must outrank " + chain[i] + " (her stated order)");
    }
    // jonsky is the same stage as lightgreen, so it must carry the identical rank.
    assert.equal(rank.jonsky, rank.lightgreen, rankName + ": jonsky must rank exactly where lightgreen does");
    // Everything not in her named chain belongs "at the bottom towards the footer" -- strictly below lightgreen.
    for (const [k, v] of Object.entries(rank)) {
      if (chain.includes(k) || k === "jonsky") continue;
      assert.ok(v < rank.lightgreen, rankName + ": " + k + " is not in her chain, so it must rank below lightgreen");
    }
  }
});

test("the collapsed light-green swatch still lights up for an automatic jonsky-tagged lead", { skip: skipWp }, () => {
  // Removing jonsky's own button (previous test) must not make the lead look un-coloured: clicking or viewing
  // the single remaining lightgreen swatch has to show as "selected" for a lead that is actually tagged jonsky.
  assert.match(wp, /tmColorOf\(lead\) === c \|\| \(c === 'lightgreen' && tmColorOf\(lead\) === 'jonsky'\)/,
    "the main list's swatch ring must treat jonsky as lightgreen");
  const vColorMatches = wp.match(/v\.color === c \|\| \(c === 'lightgreen' && v\.color === 'jonsky'\)/g) || [];
  assert.ok(vColorMatches.length >= 4, "all four personal-list swatch pickers (Tania/Jenna/Rebecca/Alek) must treat jonsky as lightgreen, found " + vColorMatches.length);
});

test("Rebecca still files her calls in exactly one place", () => {
  // ai-calls-workpilot.mjs already files every Rebecca call, so rebecca-after-call must not write a second
  // WorkPilot entry. A Dec 12 attempt to colour leads from there broke this and was reverted -- keep it broken-proof.
  assert.ok(!/queueSebastienAction/.test(reb), "rebecca-after-call must not file into WorkPilot a second time");
  assert.match(reb, /addMessages\("mariska"/, "she still reports to Mariska");
  assert.match(reb, /addMessages\("rebecca"/, "and to her own desk");
});

// ---------------------------------------------------------------- the free cookie/ADA self-test
test("the free cookie/ADA tester finally tells her someone used it", { skip: cat ? false : "cookie-ada-test.html missing" }, () => {
  assert.match(cat, /compliance-selftest-ping/, "the tool must call home at all -- it never did");
  assert.match(cat, /keepalive: true/, "fire-and-forget");
  assert.match(cat, /\.catch\(function \(\) \{\}\)/, "a failure is silent; their test still works");
  // It must send what she needs and nothing personal.
  assert.match(cat, /url: lastUrl, mode: m/);
  assert.match(cat, /privacyScore:/);
  assert.match(cat, /adaScore:/);
  for (const bad of [/selftest-ping[\s\S]{0,400}email/i, /selftest-ping[\s\S]{0,400}\bname\b/i, /selftest-ping[\s\S]{0,400}phone/i]) {
    assert.ok(!bad.test(cat), "the ping must stay count-only -- no name, email or phone");
  }
});

test("the ping endpoint is locked to her pages, capped, and stores nothing personal", () => {
  assert.ok(ping, "the function must exist");
  assert.match(ping, /"https:\/\/webswandigitalsolutions\.com"/, "the page she asked about must be allowed");
  assert.match(ping, /"https:\/\/www\.webswandigitalsolutions\.com"/);
  assert.match(ping, /"https:\/\/taniad2169\.github\.io"/, "and the GitHub Pages copy it is served from");
  assert.match(ping, /if \(!ORIGINS\.includes\(o\)\) return reply\(403/, "anything else is refused");
  assert.match(ping, /if \(t\.length > 800\) return reply\(413/, "a body cap");
  assert.match(ping, /if \(n >= 20\) return reply\(200, \{ ok: true \}, o\);/, "a per-connection cap that cannot flood Dispatch");
  assert.match(ping, /"selftest-" \+ crypto\.createHash\("sha256"\)/, "one note per site per day, not one per click");
  assert.match(ping, /upsertAuditNote/, "it writes the note Dispatch's dot counts");
  // Count-only: the IP is hashed for the cap and never stored in the note.
  assert.match(ping, /createHash\("sha256"\)\.update\(ip\)/, "the IP is only ever hashed for the rate-limit key");
  const noteCall = ping.slice(ping.indexOf("upsertAuditNote(chat, {"), ping.indexOf("}, Date.now()"));
  for (const bad of ["ip", "email", "name", "phone"]) {
    assert.ok(!new RegExp("\\b" + bad + "\\b").test(noteCall), "the note must not carry " + bad);
  }
});
