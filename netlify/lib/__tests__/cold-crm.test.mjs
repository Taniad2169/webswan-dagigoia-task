import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runActions, agentKeyByName } from "../agent-actions.mjs";
import { AGENTS } from "../team.mjs";
import { parseLeadInfo, crmAdd, crmUpdate, crmMarkPushed, crmHide, crmRefreshSent, COMMENT_MAX, CRM_MAX_ROWS, publicRow } from "../cold-crm.mjs";

const HAND = "to: dr@leedental.com; subject: Quick note; body: Hello; attach: none; links: none; practice: Lee Family Dental; contact: Dr. Ann Lee; website: https://leedental.com; state: NY; phone: (718) 555-0142";
const draft = (to) => "((GMAIL: draft | " + to + " | Quick note | Hello there.\n\nShort body.))";
const mkEnv = () => {
  const env = { crm: [], state: null, told: [], calls: [] };
  env.scriptCall = async (b) => { env.calls.push(b); return b.action === "draft" ? { ok: true, draftId: "d1" } : { ok: true, emails: [] }; };
  env.coldStore = { get: async () => env.state, set: async (s) => { env.state = s; } };
  env.crmStore = { get: async () => env.crm, set: async (r) => { env.crm = r; } };
  env.tellMariska = async (t) => { env.told.push(t); };
  return env;
};
const run = (env, from, text, leadInfoText = "") => runActions("eva", text, { scriptCall: env.scriptCall, coldStore: env.coldStore, crmStore: env.crmStore, tellMariska: env.tellMariska, from, taniaText: "", leadInfoText });

test("the hand-off's own facts become the row; 'none' and junk stay empty, nothing is invented", () => {
  const p = parseLeadInfo(HAND);
  assert.equal(p.company, "Lee Family Dental"); assert.equal(p.name, "Dr. Ann Lee"); assert.equal(p.phone, "(718) 555-0142");
  assert.equal(p.website, "https://leedental.com"); assert.equal(p.state, "NY");
  const q = parseLeadInfo("practice: Lee Dental; contact: none; phone: none; website: n/a");
  assert.equal(q.company, "Lee Dental"); assert.equal(q.name, ""); assert.equal(q.phone, ""); assert.equal(q.website, "");
  assert.deepEqual(parseLeadInfo(""), { name: "", company: "", phone: "", website: "", state: "" });
  assert.equal(parseLeadInfo("phone: call me soon").phone, "", "a phone field with no digits is not a phone number");
});

test("Eva logs every cold email she saves for Tatiana, Dispatch or Kobe on the Cold email list, with the hand-off's facts", async () => {
  for (const from of ["campaign", "dispatch", "sdr"]) {
    const env = mkEnv(); const r = await run(env, from, draft("dr@leedental.com"), HAND);
    assert.match(r.text, /Draft saved in your Gmail/);
    assert.equal(env.crm.length, 1, from);
    const row = env.crm[0];
    assert.equal(row.to, "dr@leedental.com"); assert.equal(row.subject, "Quick note"); assert.equal(row.by, from);
    assert.equal(row.company, "Lee Family Dental"); assert.equal(row.name, "Dr. Ann Lee"); assert.equal(row.phone, "(718) 555-0142");
    assert.equal(row.status, "drafted"); assert.equal(row.comment, "");
    assert.match(env.told[0], /Cold email list in WorkPilot/, "Mariska's note tells Tania where it is");
  }
});

test("nothing is logged when no draft was saved, and Sebastien's follow-ups and Tania's own drafts never land on this list", async () => {
  const env = mkEnv();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  env.state = { day: today, to: Array.from({ length: 10 }, (_, i) => "p" + i + "@x.com") };
  await run(env, "campaign", draft("eleventh@x.com"), HAND);
  assert.equal(env.crm.length, 0, "the 11th, refused email is not logged");
  const e2 = mkEnv(); await run(e2, "sebastien", draft("a@b.com")); await run(e2, "", draft("c@d.com"));
  assert.equal(e2.crm.length, 0);
  const e3 = mkEnv(); e3.scriptCall = async () => ({ ok: false, error: "nope" });
  await run(e3, "campaign", draft("a@b.com"), HAND); assert.equal(e3.crm.length, 0, "a failed save is not logged");
});

test("a broken list store never stops the draft or the Mariska note", async () => {
  const env = mkEnv(); env.crmStore = { get: async () => { throw new Error("blob down"); }, set: async () => { throw new Error("blob down"); } };
  const r = await run(env, "campaign", draft("dr@leedental.com"), HAND);
  assert.match(r.text, /Draft saved in your Gmail/); assert.equal(env.told.length, 1); assert.doesNotMatch(env.told[0], /Cold email list in WorkPilot/);
});

test("editing a row: only the five fields change, the comment is held to 500 characters, a missing row is reported", () => {
  let rows = crmAdd([], { to: "A@B.com", subject: "S", by: "campaign", company: "Co" });
  assert.equal(rows[0].to, "a@b.com");
  const id = rows[0].id;
  const long = "x".repeat(900);
  const u = crmUpdate(rows, id, { comment: long, name: "Dr. Z", phone: "555", status: "sent", by: "hacker", pushedAt: "x" });
  assert.ok(u.hit); const r = u.rows[0];
  assert.equal(r.comment.length, COMMENT_MAX); assert.equal(COMMENT_MAX, 500); assert.equal(r.name, "Dr. Z");
  assert.equal(r.status, "drafted", "status cannot be set from the screen"); assert.equal(r.by, "campaign"); assert.ok(!r.pushedAt);
  assert.equal(crmUpdate(rows, "nope", { name: "x" }).hit, false);
  assert.equal(crmUpdate(rows, id, { to: "not an email" }).rows[0].to, "a@b.com", "an invalid address is ignored");
});

test("pushing marks a row once; hiding removes only what was named; the list is capped", () => {
  let rows = crmAdd(crmAdd([], { to: "a@x.com" }), { to: "b@x.com" });
  const [b, a] = rows;
  const p = crmMarkPushed(rows, [a.id, "ghost"]); assert.equal(p.n, 1);
  assert.ok(p.rows.find((r) => r.id === a.id).pushedAt && !p.rows.find((r) => r.id === b.id).pushedAt);
  assert.equal(crmMarkPushed(p.rows, [a.id]).n, 0, "a second push does not re-mark it");
  assert.deepEqual(crmHide(p.rows, [b.id]).map((r) => r.id), [a.id]);
  let big = []; for (let i = 0; i < CRM_MAX_ROWS + 25; i++) big = crmAdd(big, { to: "n" + i + "@x.com" });
  assert.equal(big.length, CRM_MAX_ROWS); assert.equal(big[0].to, "n" + (CRM_MAX_ROWS + 24) + "@x.com");
});

test("sent detection is best effort: found in Gmail Sent -> sent, any failure -> still drafted and said so, only safe addresses are searched", async () => {
  const now = new Date("2026-12-23T18:00:00Z");
  let rows = crmAdd([], { to: "sent@x.com", subject: "S" }, new Date("2026-12-21T18:00:00Z"));
  rows = crmAdd(rows, { to: "waiting@x.com", subject: "S" }, new Date("2026-12-22T18:00:00Z"));
  rows = crmAdd(rows, { to: "bad address@x.com", subject: "S" }, new Date("2026-12-22T19:00:00Z"));
  rows = crmAdd(rows, { to: "old@x.com", subject: "S" }, new Date("2026-10-01T18:00:00Z"));
  const queries = [];
  const call = async (b) => { queries.push(b.query); return { emails: /sent@x\.com/.test(b.query) ? [{ subject: "S" }] : [] }; };
  const r = await crmRefreshSent(rows, call, { now });
  const by = (to) => r.rows.find((x) => x.to === to);
  assert.equal(by("sent@x.com").status, "sent"); assert.ok(by("sent@x.com").sentAt);
  assert.equal(by("waiting@x.com").status, "drafted");
  assert.equal(r.changed, 1);
  assert.ok(queries.every((q) => /^in:sent to:[\w.+'@-]+ newer_than:\d+d$/.test(q)), queries.join(" | "));
  assert.equal(queries.length, 2, "the address with a space and the 80-day-old draft are not searched");
  const bad = await crmRefreshSent(rows, async () => { throw new Error("script down"); }, { now });
  assert.equal(bad.changed, 0); assert.match(bad.error, /could not be checked in Gmail/);
  assert.ok(bad.rows.every((x) => x.status === "drafted"));
  assert.equal((await crmRefreshSent(rows, null, { now })).changed, 0);
});

test("the screen's function is owner-only, not scheduled, and the public row carries no internals", () => {
  const f = fs.readFileSync(new URL("../../functions/cold-crm.mjs", import.meta.url), "utf8");
  assert.ok(f.includes("verifyOwner(req)") && !/export const config/.test(f), "owner check present and no schedule");
  for (const a of ["list", "update", "pushed", "hide"]) assert.ok(f.includes('b.action === "' + a + '"'), a);
  const row = crmAdd([], { to: "a@x.com", name: "N" })[0];
  assert.deepEqual(Object.keys(publicRow(row)).sort(), ["at", "by", "comment", "company", "id", "name", "phone", "pushedAt", "sentAt", "state", "status", "subject", "to", "website"].sort());
});

test("Tatiana: the name means the new email-outreach agent, the retired Tatiana Lambert is not offered as a teammate, her picture exists", () => {
  assert.equal(AGENTS.campaign.name, "Tatiana"); assert.equal(agentKeyByName("Tatiana"), "campaign"); assert.equal(agentKeyByName("campaign"), "campaign");
  assert.match(AGENTS.tatiana.role, /RETIRED/, "the old Tatiana stays retired and untouched");
  assert.ok(fs.existsSync(new URL("../../../team/img/tatiana-email.gif", import.meta.url)));
  assert.ok(fs.existsSync(new URL("../../../team/img/tatiana.jpg", import.meta.url)), "the retired agent's own picture is untouched");
});

test("no agent sells or points to a social-media Tatiana any more: Mitsouko (the swans) and Rosie (SwanDesk AI) carry that work", async () => {
  const cs = fs.readFileSync(new URL("../call-scripts.mjs", import.meta.url), "utf8");
  assert.ok(!/Tatiana \(social media\)/.test(cs), "the SwanDesk price line must not name Tatiana");
  assert.ok(cs.includes("Rosie (ads, video and social content) from 349/mo"));
  const { actionsHelp } = await import("../agent-actions.mjs");
  const help = actionsHelp("eva");
  assert.ok(!/a post from Tatiana/.test(help) && /a post or video from Mitsouko/.test(help) && /an email campaign from Tatiana/.test(help));
  assert.match(AGENTS.campaign.system, /Mitsouko makes content for the swans/);
  assert.ok(!/SwanDesk AI's social-media persona/.test(AGENTS.campaign.system));
});
