// Tania, Dec 12 2026, her asks for Sentinel DIY:
//   "Sentinel DIY is supposed to talk to the viewer at the beginning giving the price check their websites if they
//    have one name the issues not giving them a full report if they want a bundle the stripe should add on to the
//    payment sentinel should give notification on everyone that spoke to Sentinel or tried to create a landing
//    page or do a compliance audit web analysis etc he should be friendly and conversational"
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { upsertAuditNote, auditNoteBody, WATCH_KIND } from "../sentinell-watch.mjs";
import { sentinelAmount, AUDIT_PRICES } from "../../functions/sentinel-builder.mjs";

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
const cc = read("../../functions/compliance-check.mjs");
const ar = read("../../functions/audit-request.mjs");
const sb = read("../../functions/sentinel-builder.mjs");
const NOW = Date.parse("2026-12-12T21:30:00Z");

// ---------------------------------------------------------------- the bundle adds onto the one payment
test("a bundle is added onto the single Stripe payment, never charged separately", () => {
  assert.equal(sentinelAmount(false, "").dollars, 698, "page alone");
  assert.equal(sentinelAmount(true, "").dollars, 698 + 399, "page + compliance add-on");
  assert.equal(sentinelAmount(false, "compliance").dollars, 698 + 399, "page + Full Compliance Report ($399 from Dec 26 2026)");
  assert.equal(sentinelAmount(false, "full").dollars, 698 + 1099, "page + Compliance + Website Analysis");
  assert.equal(sentinelAmount(true, "full").dollars, 698 + 399 + 1099, "everything, one payment");
  assert.equal(AUDIT_PRICES.compliance, 399);
  assert.equal(AUDIT_PRICES.full, 1099);
  // Cents must match the dollars exactly -- a mismatch here overcharges or undercharges a real customer.
  for (const [c, a] of [[false, ""], [true, ""], [false, "compliance"], [true, "full"]]) {
    const amt = sentinelAmount(c, a);
    assert.equal(amt.cents, String(amt.dollars * 100), "cents must match dollars for " + c + "/" + a);
  }
  // An unrecognised audit value must never silently add money.
  assert.equal(sentinelAmount(false, "deluxe").dollars, 698, "an unknown tier adds nothing");
  assert.equal(sentinelAmount(false, null).dollars, 698);
});

test("the pay link spells the bundle out on the invoice", () => {
  assert.match(sb, /invoice_creation\[invoice_data\]\[description\]/, "an invoice is created");
  assert.match(sb, /ADA\/Cookie Compliance Add-On \(\$399\)/, "the add-on is itemised");
  assert.match(sb, /AUDIT_NAMES\[audit\] \+ " \(\$" \+ AUDIT_PRICES\[audit\]/, "the audit is itemised at its real price");
});

// ---------------------------------------------------------------- he opens with the price, and names the issues
test("Sentinel says the price in his very first reply", () => {
  assert.match(sb, /SAY THE PRICE PLAINLY in that same first reply/, "the opening must state the price");
  assert.match(sb, /\$698 to build the page, then \$199 a month after launch/, "both figures, in the opening");
  assert.match(sb, /never as a sales pitch/, "said matter-of-factly, not pitched");
});

test("he names the KINDS of issues, and still refuses to hand over a report", () => {
  assert.match(sb, /NAMES the kinds of issues the review actually flagged -- up to three of them/);
  assert.match(sb, /never name a kind that is not in the flags below/, "he may not invent an issue");
  // The report is still withheld -- "name the issues NOT giving them a full report".
  assert.match(sb, /You do NOT give a report, a PDF, a checklist, a list or a written breakdown of any kind/);
  assert.match(sb, /never name a specific link, page, image, number, quote or fix, never say how many/);
  assert.match(sb, /takes a full inspection and audit, which is a separate paid service/);
});

test("he still checks their site when they have one, and stays conversational", () => {
  assert.match(sb, /Ask whether they ALREADY HAVE A WEBSITE\. If yes, ask for the web address/);
  assert.match(sb, /SITE REVIEW RESULT/, "a real read of their page feeds the headline");
  assert.match(sb, /Stay warm and talkative the whole way through/);
  assert.match(sb, /MATCH THEIR ENERGY/);
});

// ---------------------------------------------------------------- she hears about everyone, not just buyers
test("the audit note reads like something she can act on", () => {
  const body = auditNoteBody({ url: "https://example-dental.com", tier: "free", tierLabel: "Quick Test (ADA + Cookie score)",
    scores: { ada: 41, cookie: 22 }, state: "Illinois", email: "" });
  assert.match(body, /Free check only -- nothing to pay/);
  assert.match(body, /Site checked: https:\/\/example-dental\.com/);
  assert.match(body, /ADA 41/);
  assert.match(body, /cookie\/privacy 22/);
  assert.match(body, /Business state: Illinois/);
  assert.match(body, /Contact: not given/);
  // A zero score must still print -- it is the worst case and the most interesting one.
  assert.match(auditNoteBody({ url: "x", scores: { ada: 0 } }), /ADA 0/, "a 0 score must not be dropped as falsy");
});

test("one self-updating note per visitor: it refreshes rather than repeating, and goes quiet when nothing changed", () => {
  const snap = { sid: "cc1", url: "https://a.com", tier: "full", tierLabel: "Full Compliance Report", email: "d@a.com", amount: 799, payLinkMade: true, paid: false };
  const one = upsertAuditNote([], snap, NOW, "n1");
  assert.equal(one.length, 1);
  assert.equal(one[0].kind, WATCH_KIND, "must be the kind Dispatch's dot counts");
  assert.equal(one[0].from, "sentinell");
  assert.equal(one[0].sid, "cc1");
  assert.match(one[0].text, /Got a payment link -- NOT paid yet/, "an abandoned paid tier is visible -- this is the lead she was missing");

  // Re-polling payment with nothing changed returns the SAME array, so the dot does not re-light forever.
  assert.equal(upsertAuditNote(one, snap, NOW, "n2"), one, "an identical snapshot changes nothing");

  // They pay: the same note is refreshed in place, not duplicated.
  const paid = upsertAuditNote(one, Object.assign({}, snap, { paid: true }), NOW, "n3");
  assert.equal(paid.length, 1, "still one note for this visitor, not two");
  assert.match(paid[0].text, /PAID \$799/);
  assert.match(paid[0].text, /^💳/, "the icon changes so she can see it paid at a glance");

  // A different visitor gets their own note.
  assert.equal(upsertAuditNote(paid, Object.assign({}, snap, { sid: "cc2" }), NOW, "n4").length, 2);
  // No sid means no note rather than a malformed one.
  assert.deepEqual(upsertAuditNote([], { url: "x" }, NOW, "n5"), []);
});

test("the free audit-request form produces a named lead note", () => {
  const body = auditNoteBody({ who: "Scott Stiffle -- Always There Dental Care", url: "https://atdc.com",
    tier: "audit-request", tierLabel: "Free website audit request (dental)", interest: "ADA compliance",
    phone: "312-555-0142", email: "scott@atdc.com" });
  assert.match(body, /Who: Scott Stiffle -- Always There Dental Care/);
  assert.match(body, /Interested in: ADA compliance/);
  assert.match(body, /Contact: 312-555-0142 · scott@atdc\.com/);
});

// The functions need Netlify to run, so these assert the wiring at every exit the visitor can take.
test("EVERY compliance-check path notifies her, not just the one that took a payment", () => {
  assert.match(cc, /import \{ upsertAuditNote \} from "\.\.\/lib\/sentinell-watch\.mjs";/);
  assert.match(cc, /async function noteAudit\(snap\) \{/);
  const calls = (cc.match(/await noteAudit\(\{/g) || []).length;
  assert.equal(calls, 4, "free check, the $399 add-on, a paid tier before payment, and payment clearing -- found " + calls);
  // The free tier used to return with no trace at all; it must notify BEFORE that early return.
  const freeBlock = cc.slice(cc.indexOf('if (tierKey === "free" && !addAnalysis) {'), cc.indexOf('return reply(200, { tier: tierKey, report: freeSlice(report) }, origin);'));
  assert.match(freeBlock, /await noteAudit\(/, "the free Quick Test must notify before it returns");
  // Repeat free checks of one site in a day must share a note instead of flooding his chat.
  assert.match(cc, /"ccfree-" \+ crypto\.createHash\("sha256"\)/, "the free note is keyed on the site and the day");
  // A missed note must never break a visitor's check.
  assert.match(cc, /\} catch \(e\) \{ \/\* a missed note must never fail the visitor's check \*\/ \}/);
});

test("the free audit-request form notifies her too", () => {
  assert.match(ar, /import \{ upsertAuditNote \} from "\.\.\/lib\/sentinell-watch\.mjs";/);
  assert.match(ar, /upsertAuditNote\(chat, \{/);
  assert.match(ar, /\} catch \(e\) \{ \/\* a missed note must never fail the request \*\/ \}/);
  // It must notify AFTER the record is saved, so a note never exists for a request that was rejected.
  assert.ok(ar.indexOf('await s.setJSON("requests"') < ar.indexOf("upsertAuditNote(chat"),
    "the request is saved before the note is written");
});

test("her own founder tests still do not ping her from the DIY chat", () => {
  assert.match(sb, /if \(isFounder\) return; \/\/ her own tests do not ping her/);
});
