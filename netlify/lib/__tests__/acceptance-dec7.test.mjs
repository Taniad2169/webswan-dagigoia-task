// Dec 7 2026 local acceptance for the lavender links field, colour-only auto-lavender, the held Rebecca schedule,
// Rachel's prompt budget and the permanent off list. Call-attribution, dedupe, greeting and Rebecca-brief checks live in
// wp-sync-run / callback-dedupe / jenna-rachel-dec7 / rebecca-on-demand tests.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanLinks, linksPromptNote, linksEmailBlock, assembleLavenderEmail } from "../rachel-pipeline.mjs";
import { CALL_BLOCKS } from "../call-scripts.mjs";
import { withPhoneRules } from "../phone-rules.mjs";
import { dialerOff } from "../dialer-plan.mjs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

test("links: https only, deduped, capped at 8, labels cleaned", () => {
  const r = cleanLinks([{ label: "Sentinel\n<b>", url: "https://sentinel.example.com" }, { url: "http://insecure.example.com" }, { url: "javascript:alert(1)" },
    { url: "https://sentinel.example.com" }, "https://repo.example.com/x", ...Array.from({ length: 12 }, (_, i) => ({ url: "https://e.com/" + i }))]);
  assert.equal(r.length, 8);
  assert.equal(r[0].url, "https://sentinel.example.com");
  assert.ok(!/[<>\n]/.test(r[0].label));
  assert.ok(!r.some((x) => !x.url.startsWith("https://")));
  assert.deepEqual(cleanLinks(null), []);
});

test("links: appear verbatim in the assembled email for both campaigns; absent when none", () => {
  const links = [{ label: "Sentinel DIY", url: "https://sentinel.example.com" }, { label: "", url: "https://repo.example.com/a" }];
  for (const kind of ["advertising", "compliance"]) {
    const withL = assembleLavenderEmail({ kind, name: "Dr Lee", business: "Lee Dental", links }, { subject: "S", findings: "Findings." }, "Law para.");
    assert.ok(withL.body.includes("- Sentinel DIY: https://sentinel.example.com") && withL.body.includes("- https://repo.example.com/a"), kind);
    const noL = assembleLavenderEmail({ kind, name: "Dr Lee", business: "Lee Dental" }, { subject: "S", findings: "Findings." }, "Law para.");
    assert.ok(!/Links for you/.test(noL.body), kind + " unchanged without links");
  }
  assert.equal(linksEmailBlock([]), "");
  assert.match(linksPromptNote(links), /do not write them out or invent others/);
});

test("links: stored by lavender_add, passed through lavenderQueue to the record", () => {
  assert.match(read("../../functions/team.mjs"), /"lavq-" \+ id, \{ id, links: cleanLinks\(L\.links\)/);
  const tj = read("../team-jobs.mjs");
  assert.match(tj, /links: pkg\.links \|\| \[\]/);
  assert.match(tj, /kind: c\.kind, links: cleanLinks\(pkg\.links\)/);
});

test("WorkPilot: links field exists, links-only send skips the no-attachment prompt, auto-lavender is colour only", { skip: !fs.existsSync("/home/claude/daily-task/index.html") }, () => {
  const h = fs.readFileSync("/home/claude/daily-task/index.html", "utf8");
  assert.match(h, /id="evaLinks"/);
  assert.match(h, /kind, links: evaLinksList/);
  assert.match(h, /!attachFile && !evaLinksList\.length && !confirm\(/);
  const a = h.indexOf("else if (it.tag === 'lavender')"), b = h.indexOf("else if (it.tag === 'lightgrey')", a);
  const branch = h.slice(a, b);
  assert.ok(a > 0 && b > a);
  assert.ok(!/lavender_add/.test(branch) && !/fetch\(/.test(branch), "auto-lavender must not hand anything to Sebastien");
  assert.ok(!/setTmColor/.test(branch), "auto path never colours a lead lavender; email capture is dark green by itself");
});

test("Rebecca's hourly after-call reporting is on hold (no schedule)", () => {
  assert.match(read("../../functions/rebecca-after-call.mjs"), /^export const config = \{\};/m);
});

test("Rachel: live prompt = source + sync block stays under 30,000 and the block keeps message-taking", () => {
  const src = read("../../functions/rachel-after-call.mjs");
  const block = src.match(/const RACHEL_RULES = `([\s\S]*?)`;\nconst PHONE_RULES_END/)[1];
  const source = withPhoneRules(CALL_BLOCKS.rachel.join("\n\n"), "rachel");
  assert.ok(source.length + block.length + 4 < 29000, `total ${source.length + block.length + 4}`);
  assert.match(block, /MESSAGE FOR TANIA/);
  assert.match(block, /It was probably one of our team that called you/);
  assert.ok(source.includes("Thank you for calling The WebSwan, this is Rachel Bennett") && source.includes("Pacific, Central or Eastern"), "greeting and time-zone rules are in the main script");
  // everything dropped from the block is still carried by her main script
  for (const p of ["289 dollars a year", "399 dollars a month", "swandesk-ai.netlify.app/demo", "NEVER transfer"]) assert.ok(source.includes(p), p);
});

test("permanent off list: george and rachelout are off; rachel, rebecca, jenna, jonathan are not", () => {
  for (const k of ["george", "rachelout", "alek", "monica", "sebastien"]) assert.equal(dialerOff(k), true, k);
  for (const k of ["rachel", "rebecca", "jenna", "jonathan"]) assert.equal(dialerOff(k), false, k);
});

test("links: markup characters can never survive into the email (HTML step also escapes & and <)", () => {
  const r = cleanLinks([{ label: "<script>x</script>\"hi\"", url: "https://a.example.com/?q=1&r=2" }, { url: "https://evil.example.com/\"><img src=x onerror=1>" }, { url: "https://a.example.com/<b>" }]);
  assert.equal(r.length, 1);
  assert.equal(r[0].url, "https://a.example.com/?q=1&r=2");
  assert.ok(!/[<>]/.test(r[0].label));
  assert.match(read("../team-jobs.mjs"), /replace\(\/&\/g, "&amp;"\)\.replace\(\/<\/g, "&lt;"\)/);
});

test("colour workflow: Eva's draft keeps light grey, Jonathan's yes is light green, no-appointment is dark grey, hot only when confirmed", { skip: !fs.existsSync("/home/claude/daily-task/index.html") }, () => {
  const h = fs.readFileSync("/home/claude/daily-task/index.html", "utf8");
  assert.ok(!/setTmColor\(it\.id, 'lightgreen'\)/.test(h), "evaQueueSync must not promote light grey to light green");
  assert.match(h, /it\.tag === 'lightgrey' \|\| it\.tag === 'nobook'\) \?/, "light grey and nobook tags resolve telemarketing/AI-call leads");
  assert.match(h, /jonsky: 'lightgreen', darkgrey: 'charcoal'/);
  assert.match(h, /it\.tag === 'nobook'[\s\S]{0,400}setTmColor\(it\.leadId, 'darkgrey'\)/);
  const jac = read("../../functions/jonathan-after-call.mjs");
  assert.match(jac, /tag: confirmed \? "hot" : "nobook"/);
  assert.match(read("../team.mjs"), /"lavender", "nobook"\]\.includes/);
  assert.match(read("../../functions/voice-calls.mjs"), /leadId: f\.wpLeadId \|\| f\.id/);
});

test("duplicate calls: autodial persists each placed call immediately", () => {
  const a = read("../../functions/voice-autodial.mjs");
  assert.match(a, /dialed\.push\(to\);[^\n]*\n[\s\S]{0,700}await store\.setJSON\(dialedKey, \[\.\.\.new Set/);
});

test("Jenna's attorney WSMN call: name first, new-clients question, the offer, Rebecca demo close, no compliance or legal-outcome talk", async () => {
  const { JENNA_ATTORNEY_ADS_TASK: t } = await import("../dialer-plan.mjs");
  assert.ok(t.includes('your very first sentence is: "Hi, this is Jenna with WebSwan Media Network."')); // Dec 25 2026: never "How is it going?"
  assert.ok(t.indexOf("are you still accepting new clients") > 0 && t.indexOf("are you still accepting new clients") < t.indexOf("289 dollars a year"));
  assert.ok(/Who handles the website and online advertising[\s\S]*289 dollars a year[\s\S]*less than 25 dollars a month[\s\S]*ADA accessible with cookie consent[\s\S]*normally 1,798[\s\S]*holiday special is 899[\s\S]*AI-powered websites/.test(t));
  assert.ok(!/\b499\b/.test(t) && /899 dollars, normally 1,798[\s\S]*299 a month for hosting, maintenance, updates and security/.test(t), "website price only in the how-much rebuttal, 899/299");
  assert.match(t, /Rebecca will call to set the appointment with Tania, our founder, for specific information about our holiday promotion/);
  assert.match(t, /competitors are already ahead of the game[\s\S]*AI-powered websites[\s\S]*front door[\s\S]*credibility and knowledge/);
  assert.ok(!/(state penalty|lawsuit risk)/i.test(t) && /never mention HIPAA, lawsuits, penalties or fines/.test(t) && /Never claim a copyright year, an ADA gap or a cookie gap the brief doesn't list/.test(t), "no legal-threat wording; only true site gaps");
  assert.match(t, /Never promise cases, leads, bookings or rankings/);
});
