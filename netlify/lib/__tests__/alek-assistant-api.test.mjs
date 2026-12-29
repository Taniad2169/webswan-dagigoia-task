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
  namedExports: { askAI: async (provider, system, messages) => { asked.push({ provider, system, messages }); return { text: "ANSWER to: " + messages[messages.length - 1].content, provider }; }, readPage: async (u) => ({ url: u, title: "test page", text: "page text" }) },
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

const JPG = "/9j/4AAQSkZJRgABAQEASABIAAD/" + "A".repeat(200);
test("a photo and a document reach the model once, then are deleted; later turns never carry the photo", async () => {
  mem.clear(); mem.set("job-key", "k"); asked.length = 0; bgCalls.length = 0;
  const s = await call({ action: "send", text: "Estimate this meal", images: [{ type: "image/jpeg", data: JPG }], doc: { name: "labs.pdf", text: "Glucose 98 mg/dL" } });
  assert.equal(s.status, 200); assert.ok(s.chat);
  assert.ok([...mem.keys()].some((k) => k.startsWith("a:")), "attachment stored for the worker");
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[0]) }));
  const q = asked[asked.length - 1];
  assert.equal(q.provider, "claude-only", "a photo is only ever sent to Claude, with no fallback");
  const last = q.messages[q.messages.length - 1];
  assert.ok(Array.isArray(last.content)); assert.equal(last.content[0].type, "image"); assert.equal(last.content[0].source.media_type, "image/jpeg");
  const textPart = last.content.find((c) => c.type === "text").text;
  assert.match(textPart, /Estimate this meal/); assert.match(textPart, /\[Attached document: labs\.pdf\]/); assert.match(textPart, /Glucose 98/);
  assert.ok(![...mem.keys()].some((k) => k.startsWith("a:")), "attachment deleted after the answer");
  const l = await call({ action: "list", chat: s.chat });
  assert.deepEqual(l.turns[0].att, { images: 1, doc: "labs.pdf" });
  assert.ok(!JSON.stringify(l).includes(JPG) && !JSON.stringify(l).includes("Glucose 98"), "the list never hands the photo or document back");
  // follow-up: history is plain text, no image blocks
  const f = await call({ action: "send", chat: s.chat, text: "Now make it lower carb" });
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[1]) }));
  const q2 = asked[asked.length - 1];
  assert.ok(q2.messages.every((m) => typeof m.content === "string"), "photo is not resent");
  assert.notEqual(q2.provider, "claude-only");
});

test("a document alone goes to Claude (never the web-search brain) and photos are checked", async () => {
  mem.clear(); mem.set("job-key", "k"); asked.length = 0; bgCalls.length = 0;
  await call({ action: "send", text: "find the best price for this", doc: { name: "plan.txt", text: "Monday: oats" } });
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[0]) }));
  assert.equal(asked[asked.length - 1].provider, "claude");
  assert.equal((await call({ action: "send", text: "x", images: [1, 2, 3, 4].map(() => ({ type: "image/jpeg", data: JPG })) })).status, 400, "max 3 photos");
  assert.equal((await call({ action: "send", text: "x", images: [{ type: "image/gif", data: JPG }] })).status, 400, "only jpeg, png, webp");
  assert.equal((await call({ action: "send", text: "x", images: [{ type: "image/jpeg", data: "<script>" + "A".repeat(200) }] })).status, 400, "not base64");
  assert.equal((await call({ action: "send", text: "x", images: [{ type: "image/jpeg", data: "A".repeat(900001) }] })).status, 400, "too big");
  assert.equal((await call({ action: "send", text: "", images: [{ type: "image/jpeg", data: JPG }] })).status, 200, "a photo with no words is fine");
});

test("photos per day are capped, and deleting a chat removes unsent attachments", async () => {
  mem.clear(); mem.set("job-key", "k"); bgCalls.length = 0;
  let last;
  for (let i = 0; i < 7; i++) last = await call({ action: "send", text: "pic " + i, images: [JPG, JPG, JPG].map((data) => ({ type: "image/jpeg", data })) });
  assert.equal(last.status, 429, "20 photos a day");
  const first = await call({ action: "send", text: "one more", doc: { name: "a.txt", text: "hello" } });
  assert.ok(first.chat);
  await call({ action: "delete_chat", chat: first.chat });
  assert.ok(![...mem.keys()].some((k) => k.startsWith("a:") && k.includes(first.chat)));
});

test("fasting timer + food log are saved per person, cleaned, and never mixed", async () => {
  mem.clear(); mem.set("job-key", "k"); who = "alekreid45@gmail.com";
  const now = Date.now();
  const r = await call({ action: "health_set", health: { fast: { start: now - 3600e3, goal: 16, label: "16:8<b>" }, history: [{ start: now - 90000e3, end: now - 30000e3, goal: 16, label: "16:8" }, { start: "x", end: 1 }],
    log: { "2026-12-20": [{ id: "a1", t: "Rice & beans", kcal: 640.4, p: 22, c: 100, f: 9, fi: 12 }, { t: "", kcal: 5 }, { t: "bad", kcal: "NaN" }], "bad-date": [{ t: "x", kcal: 1 }] }, targets: { kcal: 2100, protein: 120 } } });
  assert.equal(r.status, 200);
  assert.equal(r.health.fast.label, "16:8b"); assert.equal(r.health.history.length, 1); assert.deepEqual(Object.keys(r.health.log), ["2026-12-20"]); assert.equal(r.health.log["2026-12-20"].length, 1); assert.equal(r.health.log["2026-12-20"][0].kcal, 640);
  assert.deepEqual((await call({ action: "health_get" })).health.targets, { kcal: 2100, protein: 120 });
  who = "thewebswann@gmail.com"; assert.equal((await call({ action: "health_get" })).health.fast, null, "Tania never sees Alek's log");
  who = "alekreid45@gmail.com";
  assert.equal((await call({ action: "health_set", health: { log: { "2026-12-20": Array.from({ length: 3000 }, (_, i) => ({ t: "x".repeat(70), kcal: i })) } } })).status, 413);
});

test("phone book: Tania can fill Alek's in, nobody else can; names reach the AI, numbers do not", async () => {
  mem.clear(); mem.set("job-key", "k"); asked.length = 0; bgCalls.length = 0;
  who = "thewebswann@gmail.com";
  const set = await call({ action: "contacts_set", for: "alekreid45@gmail.com", contacts: [{ name: "Mom (Tania)", phone: "(415) 877-0687" }, { name: "Bad", phone: "12" }, { name: "mom (tania)", phone: "4158770687" }] });
  assert.equal(set.status, 200); assert.deepEqual(set.contacts, [{ name: "Mom (Tania)", phone: "+14158770687" }], "normalized, bad and duplicate dropped");
  assert.equal((await call({ action: "contacts_set", for: "someone@else.com", contacts: [] })).status, 403, "only Alek's book can be set for him");
  who = "alekreid45@gmail.com";
  assert.equal((await call({ action: "contacts_set", for: "alekreid45@gmail.com", contacts: [{ name: "X", phone: "4155550100" }] })).status, 403, "Alek cannot use the owner path");
  assert.deepEqual((await call({ action: "contacts_get" })).contacts, [{ name: "Mom (Tania)", phone: "+14158770687" }]);
  assert.equal((await call({ action: "contacts_set", contacts: [{ name: "Mom (Tania)", phone: "4158770687" }, { name: "Foreman Mike", phone: "925-555-0142" }] })).contacts.length, 2, "he can edit his own");
  await call({ action: "send", text: "Text mom that I am running late" });
  await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(bgCalls[0]) }));
  const sys = asked[asked.length - 1].system;
  assert.match(sys, /PEOPLE IN HIS PHONE BOOK[^\n]*Mom \(Tania\); Foreman Mike/); assert.ok(!/\+1415877|4158770687|925-?555/.test(sys), "no numbers go to the AI");
});

test("phone book holds a real address book (60 people) and no more", async () => {
  mem.clear(); mem.set("job-key", "k"); who = "alekreid45@gmail.com";
  const many = Array.from({ length: 80 }, (_, i) => ({ name: "Person " + i, phone: "415555" + String(1000 + i) }));
  const r = await call({ action: "contacts_set", contacts: many });
  assert.equal(r.status, 200); assert.equal(r.contacts.length, 60); assert.equal(r.contacts[59].name, "Person 59");
});
