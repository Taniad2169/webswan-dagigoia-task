import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runActions } from "../agent-actions.mjs";
import { AGENTS } from "../team.mjs";
import { COLD_DAILY_LIMIT, coldDecide, coldRecord, coldLeft, coldEmailContext } from "../cold-email.mjs";

const DAY = "2026-12-21";
const draft = (to, subj = "S") => "((GMAIL: draft | " + to + " | " + subj + " | Hello there.\n\nShort body.))";
const mkEnv = (initial = null) => {
  const env = { saved: [], told: [], state: initial, calls: [] };
  env.scriptCall = async (b) => { env.calls.push(b); return b.action === "draft" ? { ok: true, draftId: "d" + env.calls.length } : { ok: true, emails: [] }; };
  env.coldStore = { get: async () => env.state, set: async (s) => { env.state = s; } };
  env.tellMariska = async (t) => { env.told.push(t); };
  env.crm = [];
  env.crmStore = { get: async () => env.crm, set: async (r) => { env.crm = r; } };
  return env;
};
const run = (env, from, text) => runActions("eva", text, { scriptCall: env.scriptCall, coldStore: env.coldStore, crmStore: env.crmStore, tellMariska: env.tellMariska, from, taniaText: "", leadInfoText: env.leadInfoText || "" });

test("the daily limit is 10 and the rules are pure and Pacific-day based", () => {
  assert.equal(COLD_DAILY_LIMIT, 10);
  let st = null;
  for (let i = 0; i < 10; i++) { const d = coldDecide(st, "a" + i + "@x.com", DAY); assert.ok(d.ok, "email " + (i + 1)); st = coldRecord(st, "a" + i + "@x.com", DAY); }
  assert.equal(coldLeft(st, DAY), 0);
  const d11 = coldDecide(st, "late@x.com", DAY); assert.equal(d11.ok, false); assert.match(d11.reason, /limit of 10/);
  assert.equal(coldDecide(st, "A3@X.com", DAY).ok, false, "same address, any case, is a duplicate");
  assert.equal(coldDecide(st, "late@x.com", "2026-12-22").ok, true, "a new day starts fresh");
  assert.deepEqual(coldRecord(st, "a1@x.com", DAY).to.length, 10, "recording a duplicate does not add it twice");
});

test("Eva saves Tatiana's draft, counts it, and Mariska is told automatically", async () => {
  const env = mkEnv(); const r = await run(env, "campaign", draft("dr@practice.com", "A quick note on your website"));
  assert.equal(env.calls.filter((c) => c.action === "draft").length, 1);
  assert.match(r.text, /Draft saved in your Gmail/);
  assert.equal(env.told.length, 1);
  assert.match(env.told[0], /From Eva \(automatic\)/); assert.match(env.told[0], /dr@practice\.com/); assert.match(env.told[0], /Tatiana/); assert.match(env.told[0], /ready for you to review and send/); assert.match(env.told[0], /1 of 10/);
  assert.equal(env.state.to.length, 1);
});

test("the 11th cold email and a second email to the same address are refused, nothing is saved, Mariska is not told", async () => {
  const env = mkEnv();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  env.state = { day: today, to: Array.from({ length: 10 }, (_, i) => "p" + i + "@x.com") };
  const r = await run(env, "dispatch", draft("new@x.com"));
  assert.equal(env.calls.length, 0); assert.match(r.text, /No draft saved/); assert.match(r.text, /limit of 10/); assert.equal(env.told.length, 0);
  const env2 = mkEnv({ day: today, to: ["dup@x.com"] });
  const r2 = await run(env2, "campaign", draft("DUP@x.com"));
  assert.equal(env2.calls.length, 0); assert.match(r2.text, /already drafted today/);
});

test("a draft that fails to save is not counted and Mariska is not told it is ready", async () => {
  const env = mkEnv(); env.scriptCall = async () => ({ ok: false, error: "no confirmation" });
  const r = await run(env, "campaign", draft("dr@practice.com"));
  assert.match(r.text, /NOT saved/); assert.equal(env.state, null); assert.equal(env.told.length, 0);
});

test("Sebastien's follow-ups and Tania's own drafts are not limited or auto-announced; Kobe's are announced but not limited", async () => {
  for (const from of ["sebastien", "", undefined]) {
    const env = mkEnv(); const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
    env.state = { day: today, to: Array.from({ length: 10 }, (_, i) => "p" + i + "@x.com") };
    const r = await run(env, from, draft("z@x.com"));
    assert.match(r.text, /Draft saved/, String(from)); assert.equal(env.told.length, 0, String(from)); assert.equal(env.state.to.length, 10, "not counted: " + String(from));
  }
  const k = mkEnv(); const kr = await run(k, "sdr", draft("k@x.com"));
  assert.match(kr.text, /Draft saved/); assert.equal(k.told.length, 1); assert.equal(k.state, null, "Kobe's drafts are announced, not counted");
});

test("the prospect's earlier email is shown read-only before Tatiana writes, and the safe-query rule holds", async () => {
  const queries = [];
  const scriptCall = async (b) => { queries.push(b); return b.query.includes("replied@x.com") ? { emails: [{ date: "2026-12-01", from: "Dr Reply <replied@x.com>", subject: "Re: your website", snippet: "Yes please call me" }] } : { emails: [] }; };
  const common = { scriptCall, site: true, load: async () => ({ day: new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }), to: ["a@x.com", "b@x.com"] }), read: async () => [{ url: "https://leedental.com", text: "Lee Dental" }], style: async () => "STYLE READ: blue" };
  const out = await coldEmailContext("TASK: EMAIL DRAFT\nWebsite or business email to inspect: replied@x.com and https://leedental.com", common);
  assert.match(out, /2 of 10 cold-email drafts already handed to Eva, 8 left/);
  assert.match(out, /WEBSITE TEXT[\s\S]*Lee Dental/); assert.match(out, /STYLE READ: blue/);
  assert.match(out, /READ-ONLY/); assert.match(out, /Yes please call me/); assert.match(out, /If they ever REPLIED, do not write a cold first-touch/);
  assert.match(out, /leedental\.com: no earlier email found/);
  for (const q of queries) { assert.equal(q.action, "inbox"); assert.match(q.query, /^\((from|to):[\w.+@'-]+ OR (from|to):[\w.+@'-]+\)$/, "only plain address characters reach a Gmail search: " + q.query); }
  // a free mailbox is searched by its full address, never by its provider's domain
  queries.length = 0;
  await coldEmailContext("check dr.smith@gmail.com", { ...common, site: false });
  assert.ok(queries.length === 1 && queries[0].query.includes("dr.smith@gmail.com") && !/from:gmail\.com/.test(queries[0].query));
  // an unreadable Gmail is said out loud, never read as "no earlier contact"
  const bad = await coldEmailContext("x@y.com", { ...common, site: false, scriptCall: async () => { throw new Error("bridge down"); } });
  assert.match(bad, /could not read Gmail \(bridge down\)\. Do not assume there was no earlier contact/);
});

test("the wiring is in place: relay passes who asked, both paths load the context, Eva's rule names the new senders", () => {
  const jobs = fs.readFileSync(new URL("../team-jobs.mjs", import.meta.url), "utf8");
  assert.ok(jobs.includes('from: last.kind === "agentmsg" ? last.from : ""') && jobs.includes("coldEmailContext(String(last.text || \"\"), { scriptCall, site: true })"));
  const fn = fs.readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  assert.ok(fn.includes('coldEmailContext(text, { scriptCall, site: false })'));
  const e = AGENTS.eva.system;
  for (const k of ["Tatiana or Dispatch (cold outreach emails", "not the follow-up emails from the cold callers' calls", "at most 10 cold-email drafts a day", "write NO \"TO MARISKA:\" line for them", "TO MARISKA:"]) assert.ok(e.includes(k), "Eva rule missing: " + k);
  const c = AGENTS.campaign.system;
  for (const k of ["YOU ARE STANDALONE", "up to 10 cold emails a day", "YOUR GMAIL ACCESS (read-only)", "thewebswann@gmail.com", "PROFILE THE PROSPECT LIKE SEBASTIEN DOES", "Eva, who saves your finished email as a draft", "MARISKA, who the office tells automatically"].map((x) => x.replace("Eva, who", "EVA, who"))) assert.ok(c.includes(k), "campaign brain missing: " + k);
});
