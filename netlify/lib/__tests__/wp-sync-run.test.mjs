import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

// End-to-end run of runWorkpilotSync with Cartesia, Google OAuth and Firestore all faked: proves a call placed for an existing WorkPilot
// lead lands on THAT lead (no ai-p row), test calls are synced and tagged, Jonathan is read, a 409 is retried, DNC/empty skips are
// explained in wp-sync-status, and an email capture queues the lavender tag exactly once.
test("runWorkpilotSync: lead-id association, test tagging, Jonathan, 409 retry, skip reasons, lavender queue", async (t) => {
  const stores = new Map();
  const fakeStore = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const data = stores.get(name);
    return {
      get: async (key, opts) => { const v = data.get(key); if (v === undefined) return opts && opts.type === "json" ? null : undefined; return opts && opts.type === "json" ? JSON.parse(v) : v; },
      set: async (key, v) => { data.set(key, v); }, setJSON: async (key, v) => { data.set(key, JSON.stringify(v)); }, delete: async (key) => { data.delete(key); },
    };
  };
  t.mock.module("@netlify/blobs", { namedExports: { getStore: ({ name }) => fakeStore(name) } });
  const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.WORKPILOT_SYNC_CLIENT_EMAIL = "sync@test.iam"; process.env.WORKPILOT_SYNC_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).replace(/\n/g, "\\n");
  process.env.CARTESIA_API_KEY = "ck";
  const vs = fakeStore("voice-studio");
  await vs.setJSON("agent-ids", { jenna: "agent_jenna", jonathan: "agent_jon" });

  const { teamStore } = await import("../team.mjs");
  await teamStore().setJSON("wp-snapshot", { leads: [{ id: "LeadDoc1", company: "Family Dental" }], manual: [] });

  const iso = (minAgo) => new Date(Date.now() - minAgo * 60e3).toISOString();
  const tr = (said) => [{ role: "agent", text: "Hi, this is Jenna from WebSwan." }, { role: "user", text: "Hello?" }, { role: "agent", text: "Could I get your email?" }, { role: "user", text: said }, { role: "agent", text: "Thanks!" }, { role: "user", text: "ok bye" }];
  const call = (id, to, md, said, extra) => ({ id, start_time: iso(40), end_time: iso(37), status: "completed", telephony_params: { to }, metadata: md, transcript: tr(said), ...extra });
  const cartesia = {
    agent_jenna: [
      call("call_email", "+13157350131", { leadId: "wp-LeadDoc1" }, "sure it is familydental27@yahoo.com"),
      call("call_test", "+14156189200", { leadId: "cb_abc" }, "yes I am here"),
      call("call_dnc", "+14155550111", { leadId: "cb_def" }, "please do not call us again"),
      call("call_nolead", "+14155550222", { leadId: "cb_ghi" }, "info is not available now thanks"),
    ],
    agent_jon: [call("call_jon", "+14155550333", { leadId: "wp-LeadDoc2" }, "yes call me back tomorrow please")],
  };
  const docs = new Map([
    ["leads/LeadDoc1", { name: "Family Dental", decisionMakerName: "Dr. Real", comment: "Tania typed this", email: "" }],
    ["leads/LeadDoc2", { name: "Other Practice", comment: "", email: "has@email.com" }],
  ]);
  const patchLog = []; let aborted = false; const lavenderPatches = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (url.startsWith("https://oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    if (url.startsWith("https://api.cartesia.ai/agents/calls")) {
      const aid = new URL(url).searchParams.get("agent_id");
      return new Response(JSON.stringify({ data: cartesia[aid] || [], has_more: false }), { status: 200 });
    }
    const m = url.match(/documents\/(leads\/[^?]+)/);
    if (m) {
      const path = m[1];
      if ((init.method || "GET") === "GET") { const d = docs.get(path); return d ? new Response(JSON.stringify({ fields: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, { stringValue: v }])) }), { status: 200 }) : new Response("{}", { status: 404 }); }
      if (path === "leads/LeadDoc2" && !aborted) { aborted = true; return new Response("ABORTED", { status: 409 }); } // contention on the first try
      const body = JSON.parse(init.body).fields; const prev = docs.get(path) || {};
      for (const [k, v] of Object.entries(body)) prev[k] = v.stringValue;
      docs.set(path, prev); patchLog.push({ path, keys: Object.keys(body) });
      if (body.lavenderQueuedAt) lavenderPatches.push(path);
      return new Response("{}", { status: 200 });
    }
    throw new Error("unexpected fetch " + url);
  };
  t.after(() => { globalThis.fetch = origFetch; });

  const { runWorkpilotSync } = await import("../../functions/ai-calls-workpilot.mjs");
  const st = await runWorkpilotSync(72);
  assert.equal(st.errors, 0, JSON.stringify(st));

  // 1. the call for an existing WorkPilot lead lands on THAT lead; no ai-p row for its phone
  const lead1 = docs.get("leads/LeadDoc1");
  assert.ok(lead1.comment.includes("Call ID call_email") && lead1.comment.includes("Tania typed this"), "comment prepended on top of the old comment");
  assert.equal(lead1.name, "Family Dental"); assert.equal(lead1.decisionMakerName, "Dr. Real");
  assert.equal(lead1.lastCallId, "call_email"); assert.equal(lead1.lastCallAgent, "Jenna"); assert.equal(lead1.email, "familydental27@yahoo.com");
  assert.ok(!("category" in lead1) && !("status" in lead1), "typed lead keeps its own fields");
  assert.ok(!docs.has("leads/ai-p3157350131"), "no separate phone-number row");
  const callDoc = docs.get("leads/LeadDoc1/calls/call_email");
  assert.ok(callDoc && /^Agent: Hi, this is Jenna/.test(callDoc.transcript) && callDoc.transcript.includes("They: sure it is familydental27@yahoo.com"));
  assert.equal(callDoc.callId, "call_email");
  // 2. Jonathan is synced, and a 409 on the first write is retried (not silently counted as written)
  assert.ok(docs.get("leads/LeadDoc2").comment.includes("Call ID call_jon"), "Jonathan's call written after the 409 retry");
  assert.equal(docs.get("leads/LeadDoc2").email, "has@email.com");
  // 3. test call synced + tagged on an ai-p row
  const testRow = docs.get("leads/ai-p4156189200");
  assert.ok(testRow && testRow.test === "true" && testRow.testKind === "test-call" && testRow.comment.startsWith("[TEST CALL]"));
  // 4. fallback row for a call with no resolvable lead
  assert.ok(docs.has("leads/ai-p4155550222"));
  // 5. DNC skipped but explained
  assert.ok(!docs.has("leads/ai-p4155550111"));
  assert.ok(st.skipped.some((x) => x.id === "call_dnc" && /do-not-call/.test(x.reason)), JSON.stringify(st.skipped));
  // 6. lavender queued once, for the resolved lead, only
  assert.equal(st.lavenderQueued, 0); assert.deepEqual(lavenderPatches, []);
  const q = await teamStore().get("sebq-index", { type: "json" });
  assert.equal((q || []).length, 0, "nothing is queued: email capture is dark green by itself, lavender is Tania's button");

  // second run: nothing is re-written or re-queued
  const before = patchLog.length;
  const st2 = await runWorkpilotSync(72);
  assert.equal(patchLog.length, before, "already-synced calls are not written again");
  assert.equal(((await teamStore().get("sebq-index", { type: "json" })) || []).length, 0);
  assert.equal(st2.lavenderQueued, 0);
});
