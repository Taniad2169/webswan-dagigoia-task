import test, { mock } from "node:test";
import assert from "node:assert/strict";

// An in-memory stand-in for Netlify Blobs, so the real API and worker code run end to end without a network.
const mem = new Map();
const mkStore = () => ({
  async get(k, o) { if (!mem.has(k)) return null; const v = mem.get(k); return o && o.type === "json" ? JSON.parse(v) : v; },
  async set(k, v) { mem.set(k, String(v)); },
  async setJSON(k, v) { mem.set(k, JSON.stringify(v)); },
  async delete(k) { mem.delete(k); },
  async list({ prefix = "" } = {}) { return { blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
});
let who = "alekreid45@gmail.com";
const asked = [];
mock.module("@netlify/blobs", { namedExports: { getStore: () => mkStore() } });
mock.module(new URL("../auth.mjs", import.meta.url).href, {
  namedExports: {
    verifyOwner: async (req, extra = []) => { if (!who) throw new Error("no"); if (![...extra, "thewebswann@gmail.com"].includes(who)) throw new Error("not allowed"); return who; },
    reply: (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }),
    cors: () => ({}),
  },
});
mock.module(new URL("../team.mjs", import.meta.url).href, {
  namedExports: { askAI: async (provider, system, messages) => { asked.push({ provider, system, messages }); return { text: "ANSWER to: " + messages[messages.length - 1].content, provider }; } },
});
const bgCalls = [];
const realFetch = globalThis.fetch;

const api = (await import("../../functions/alek-assistant.mjs")).default;
const worker = (await import("../../functions/alek-assistant-background.mjs")).default;
const call = async (body) => { const r = await api(new Request("https://x/.netlify/functions/alek-assistant", { method: "POST", headers: { origin: "https://taniad2169.github.io" }, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
// The API starts the worker over HTTP; here that call runs the real worker directly.
globalThis.fetch = async (url, init) => {
  if (String(url).includes("alek-assistant-background")) { bgCalls.push(JSON.parse(init.body)); mem.set("__job", init.headers["x-job-key"]); return new Response(null, { status: 202 }); }
  return realFetch(url, init);
};
const runWorker = async (payload) => worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": mem.get("__job") }, body: JSON.stringify(payload) }));
// the worker reads the shared key from the "team" store (same in-memory map here)
mem.set("job-key", "k"); 

test("a new chat, a second chat, and the green dot move correctly", async () => {
  mem.clear(); mem.set("job-key", "k");
  const s1 = await call({ action: "send", text: "Quiz me on box fill" });
  assert.equal(s1.status, 200); assert.ok(s1.chat && s1.id && s1.started);
  let st = await call({ action: "status" }); assert.equal(st.pending, 1); assert.equal(st.unseen, 0);
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[0]) }));
  st = await call({ action: "status" }); assert.equal(st.pending, 0); assert.equal(st.unseen, 1); assert.equal(st.byChat[s1.chat], 1);
  const s2 = await call({ action: "send", text: "Help me reply to my landlord" });
  assert.notEqual(s2.chat, s1.chat);
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[1]) }));
  const chats = await call({ action: "chats" });
  assert.equal(chats.chats.length, 2); assert.equal(chats.unseen, 2);
  assert.equal(chats.chats[0].id, s2.chat, "newest chat first"); assert.equal(chats.chats[0].title, "Help me reply to my landlord");
  const l1 = await call({ action: "list", chat: s1.chat });
  assert.equal(l1.turns.length, 1); assert.equal(l1.turns[0].status, "done"); assert.ok(l1.turns[0].answer.startsWith("ANSWER to: Quiz me"));
  await call({ action: "seen", chat: s1.chat });
  st = await call({ action: "status" }); assert.equal(st.unseen, 1); assert.deepEqual(Object.keys(st.byChat), [s2.chat]);
  assert.equal((await call({ action: "list", chat: s1.chat })).turns[0].seen, true);
});

test("a follow-up stays in its chat and only that chat's history reaches the model", async () => {
  mem.clear(); mem.set("job-key", "k"); asked.length = 0; bgCalls.length = 0;
  const a = await call({ action: "send", text: "Chat A first question" });
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[0]) }));
  const b = await call({ action: "send", text: "Chat B first question" });
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[1]) }));
  const a2 = await call({ action: "send", chat: a.chat, text: "Chat A follow up" });
  assert.equal(a2.chat, a.chat);
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[2]) }));
  const last = asked[asked.length - 1].messages.map((m) => m.content).join(" | ");
  assert.ok(last.includes("Chat A first question") && last.includes("Chat A follow up"));
  assert.ok(!last.includes("Chat B"), "another chat's messages must not leak into this one");
  assert.equal((await call({ action: "list", chat: a.chat })).turns.length, 2);
  assert.equal((await call({ action: "send", chat: "20261221-000000-zzzzzz", text: "x" })).status, 404);
});

test("deleting a chat removes its turns, markers and title, and a stray worker run leaves nothing behind", async () => {
  mem.clear(); mem.set("job-key", "k"); bgCalls.length = 0;
  const a = await call({ action: "send", text: "to be deleted" });
  assert.equal((await call({ action: "delete_chat", chat: a.chat })).status, 200);
  assert.deepEqual([...mem.keys()].filter((k) => !k.startsWith("job-key") && k !== "__job"), []);
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[0]) }));
  assert.deepEqual([...mem.keys()].filter((k) => !k.startsWith("job-key") && k !== "__job"), [], "no orphan turn or stuck green dot");
});

test("strangers and bad input are refused", async () => {
  mem.clear(); mem.set("job-key", "k");
  who = "stranger@example.com"; assert.equal((await call({ action: "chats" })).status, 401);
  who = "alekreid45@gmail.com";
  assert.equal((await call({ action: "list", chat: "../../x" })).status, 400);
  assert.equal((await call({ action: "send", text: "   " })).status, 400);
  assert.equal((await call({ action: "nope" })).status, 400);
  // the worker answers nobody without the job key
  const r = await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "wrong" }, body: "{}" })); assert.equal(r.status, 403);
});
