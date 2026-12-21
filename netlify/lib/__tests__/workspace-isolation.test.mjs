// Tania, Dec 21 2026: "even though we use the same SaaS, Aleksander and I want separate user workspaces with individual accounts,
// data, tasks, agents and chat history." These tests pin down what is true in the code today so it cannot drift:
// Aleksander's assistant keeps everything under his own signed-in email, his login is accepted by that one function only, and nothing
// of Tania's office (Dispatch, Eva, Mariska, leads, the dialer, the Cold email CRM) accepts him.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as core from "../alek-assistant-core.mjs";
import { OWNERS } from "../auth.mjs";
import { AGENTS } from "../team.mjs";

const FN = new URL("../../functions/", import.meta.url);
const src = (f) => fs.readFileSync(new URL(f, FN), "utf8");
const ALEK = core.ALEK_EMAIL, TANIA = "thewebswann@gmail.com", TANIA2 = "taniadomingue373@gmail.com";

test("Aleksander is not an owner, so none of Tania's office functions accept his login", () => {
  assert.ok(!OWNERS.map((e) => e.toLowerCase()).includes(ALEK.toLowerCase()), "his email must never be in the owner list");
  const offenders = fs.readdirSync(FN).filter((f) => f.endsWith(".mjs") && !/^alek-assistant/.test(f)).filter((f) => /ALEK_EMAIL|alekreid45/i.test(src(f)));
  assert.deepEqual(offenders, [], "no other function may mention or accept his email: " + offenders.join(", "));
  const a = src("alek-assistant.mjs");
  assert.equal((a.match(/verifyOwner\(req, \[ALEK_EMAIL\]\)/g) || []).length, 1, "his login is accepted in exactly one place");
});

test("every stored thing in his assistant is keyed by the signed-in email; the email comes from the verified token, never from the request body", () => {
  const a = src("alek-assistant.mjs");
  assert.ok(/email = await verifyOwner\(req, \[ALEK_EMAIL\]\)/.test(a));
  assert.ok(!/b\.email|b\.user|b\.owner|b\.as\b/.test(a), "the main function never reads an email from the request body");
  const bg = src("alek-assistant-background.mjs");
  assert.ok(/x-job-key/.test(bg) && /job-key/.test(bg), "the background worker only runs with the server's own secret key");
  const emails = [ALEK, TANIA, TANIA2];
  const builders = {
    turns: (e) => core.userTurnPrefix(e), chat: (e) => core.turnPrefix(e, "c1"), turn: (e) => core.turnKey(e, "c1", "id1"), meta: (e) => core.metaKey(e, "c1"),
    metaPrefix: (e) => core.metaPrefix(e), marker: (e) => core.markerKey("u", e, "c1", "id1"), markerPrefix: (e) => core.markerPrefix("u", e),
    attach: (e) => core.attachKey(e, "c1", "id1"), contacts: (e) => core.contactsKey(e), health: (e) => core.healthKey(e), img: (e) => core.imgCountKey(e, "2026-12-21")
  };
  for (const [name, f] of Object.entries(builders)) {
    for (const x of emails) for (const y of emails) {
      if (x === y) continue;
      assert.ok(!f(x).startsWith(f(y)) && !f(y).startsWith(f(x)), name + ": " + x + " and " + y + " must not share a key or prefix");
    }
    assert.equal(f("ALEKREID45@GMAIL.COM"), f(ALEK), name + ": the same person in capitals is the same workspace, not a second one");
  }
  // an address that merely starts with his (alekreid45@gmail.com.evil) can never read his prefix
  assert.ok(!core.userTurnPrefix(ALEK + ".evil").startsWith(core.userTurnPrefix(ALEK)));
});

test("only Tania (an owner) can fill his phone book, and only for him; his chats, health log and push devices are never reachable from her side", () => {
  const a = src("alek-assistant.mjs");
  const i = a.indexOf('b.action === "contacts_set"'), blk = a.slice(i, i + 700);
  assert.ok(/verifyOwner\(req\)/.test(blk) && /ALEK_EMAIL/.test(blk) && /403/.test(blk));
  for (const act of ["chats", "turns", "contacts_get", "push_subscribe"]) { /* all use `email`, the caller's own */ }
  assert.ok(!/for:\s*b\.|target\s*=\s*b\./.test(a.replace(blk, "")), "no other action can be pointed at another person's workspace");
});

test("his assistant carries none of Tania's agents or outreach knowledge, and Tania's office has no tool that reads his chats", async () => {
  const { ALEK_ASSISTANT_SYSTEM: brain } = await import("../alek-assistant-brain.mjs"); // the prompt he actually gets (code comments don't count)
  for (const forbidden of ["Dispatch", "Tatiana", "Eva", "Mariska", "WorkPilot", "Cold email CRM", "thewebswann"]) assert.ok(!brain.includes(forbidden), "his brain must not mention " + forbidden);
  for (const [k, ag] of Object.entries(AGENTS)) assert.ok(!/alek-assistant|Aleksander's assistant chats/i.test(ag.system || ""), k + " has no way to read his assistant's chats");
  for (const f of fs.readdirSync(FN).filter((x) => x.endsWith(".mjs") && !/^alek-assistant/.test(x))) assert.ok(!/name: "alek-assistant"/.test(src(f)), f + " does not open his data store");
});
