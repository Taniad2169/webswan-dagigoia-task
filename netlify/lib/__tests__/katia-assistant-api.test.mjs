import test, { mock } from "node:test";
import assert from "node:assert/strict";

// In-memory stand-ins so the real API and worker run end to end without a network. Stores are kept per NAME, so we can see Katia never touches another app's store.
const stores = new Map(); const usedNames = new Set();
const mkStore = (name) => {
  usedNames.add(name); if (!stores.has(name)) stores.set(name, new Map()); const mem = stores.get(name);
  return {
    async get(k, o) { if (!mem.has(k)) return null; const v = mem.get(k); return o && o.type === "json" ? JSON.parse(v) : v; },
    async set(k, v) { mem.set(k, String(v)); }, async setJSON(k, v) { mem.set(k, JSON.stringify(v)); }, async delete(k) { mem.delete(k); },
    async list({ prefix = "" } = {}) { return { blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) }; },
  };
};
const OWNERS = ["thewebswann@gmail.com", "taniadomingue373@gmail.com"];
let who = "franzlambert2@gmail.com";
mock.module("@netlify/blobs", { namedExports: { getStore: ({ name }) => mkStore(name) } });
mock.module(new URL("../auth.mjs", import.meta.url).href, { namedExports: {
  verifyOwner: async (req, extra = []) => { if (!who) throw new Error("no"); if (![...OWNERS, ...extra].includes(who)) throw new Error("not owner"); return who; },
  reply: (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }), cors: () => ({}) } });

const asked = []; let answer = "ok"; let askFail = ""; const pages = {}; let pageFail = false;
mock.module(new URL("../team.mjs", import.meta.url).href, { namedExports: {
  askAI: async (provider, system, messages) => { asked.push({ provider, system, messages }); if (askFail) throw new Error(askFail); return { text: answer, provider: "deepseek" }; },
  readPage: async (u) => { if (pageFail) throw new Error("HTTP 403"); return { url: u, title: "Smile Dental - Contact", text: pages[u] || "Dr. Ann Lee, owner. Call 619-555-0100. ann@smile.com" }; },
} });

const scriptCalls = []; let inboxReply = { emails: [{ from: "Dr Lee <lee@x.com>", subject: "Re: hello", date: "2026-12-30T15:00:00Z", snippet: "Yes, call me" }] }; let draftFail = false;
const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxAbCdEfGhIjKlMnOpQ_123/exec";
const realFetch = globalThis.fetch; const bg = [];
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (u.includes("katia-assistant-background")) { bg.push(JSON.parse(init.body)); return new Response(null, { status: 202 }); }
  if (u.startsWith("https://script.google.com/")) {
    const b = JSON.parse(init.body); scriptCalls.push(b);
    const out = b.action === "ping" ? { ok: true, account: "franzlambert2@gmail.com" } : b.action === "inbox" ? inboxReply : b.action === "agenda" ? { events: [{ title: "Call with Pierre", start: "2026-12-31T15:00:00Z", end: "2026-12-31T15:30:00Z", where: "" }] } : b.action === "draft" ? (draftFail ? { error: "quota" } : { ok: true, draftId: "d1" }) : { error: "unknown action" };
    return new Response(JSON.stringify(out), { status: 200 });
  }
  return realFetch(url, init);
};
const api = (await import("../../functions/katia-assistant.mjs")).default;
const worker = (await import("../../functions/katia-assistant-background.mjs")).default;
const call = async (body) => { const r = await api(new Request("https://x/.netlify/functions/katia-assistant", { method: "POST", headers: { origin: "https://taniad2169.github.io" }, body: JSON.stringify(body) })); const j = await r.json(); return { status: r.status, ...j }; };
const run = async (payload) => worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(payload) }));
const reset = () => { who = "franzlambert2@gmail.com"; answer = "ok"; askFail = ""; pageFail = false; draftFail = false; asked.length = 0; scriptCalls.length = 0; bg.length = 0; stores.clear(); stores.set("team", new Map([["job-key", "k"]])); };
const ask = async (text, extra = {}) => { const s = await call({ action: "send", text, ...extra }); await run(bg[bg.length - 1]); return { s, list: await call({ action: "list", chat: s.chat }) }; };
const connect = async () => { await call({ action: "bridge_get" }); return call({ action: "bridge_set", url: SCRIPT_URL }); };

test("only Franz gets in: Tania's two accounts, other staff and strangers are refused", async () => {
  reset(); await ask("Private thing");
  for (const e of ["thewebswann@gmail.com", "taniadomingue373@gmail.com", "alekreid45@gmail.com", "stranger@example.com"]) { who = e; assert.equal((await call({ action: "chats" })).status, 401, e); assert.equal((await call({ action: "tasks_get" })).status, 401, e); assert.equal((await call({ action: "leads_get" })).status, 401, e); assert.equal((await call({ action: "bridge_get" })).status, 401, e); }
  who = null; assert.equal((await call({ action: "chats" })).status, 401);
  assert.equal((await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "wrong" }, body: "{}" }))).status, 403);
  who = "franzlambert2@gmail.com"; assert.equal((await call({ action: "chats" })).status, 200);
  assert.equal((await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify({ ws: "tania", chat: "20261230-000000-abcdef", id: "20261230-000000-abcdeg" }) }))).status, 400);
});

test("she answers on DeepSeek ONLY (strict mode), and uses her own store and no other agent's", async () => {
  reset(); answer = "Bonjour Franz.";
  const { list } = await ask("Bonjour Katia");
  assert.equal(list.turns[0].status, "done"); assert.equal(list.turns[0].answer, "Bonjour Franz."); assert.equal(asked.length, 1);
  assert.equal(asked[0].provider, "deepseek-only"); assert.match(asked[0].system, /You are Katia, Franz Lambert II/);
  assert.deepEqual([...usedNames].filter((n) => !["katia-assistant", "team"].includes(n)), [], "no other store is touched");
  assert.equal((await call({ action: "status" })).unseen, 1); await call({ action: "seen", chat: list.chat });
  assert.equal((await call({ action: "status" })).unseen, 0);
});

test("if DeepSeek is not connected she says so; nothing is answered by another model", async () => {
  reset(); askFail = "DeepSeek is not connected yet. Add DEEPSEEK_API_KEY in Netlify.";
  const { list } = await ask("hello"); assert.equal(list.turns[0].status, "error"); assert.match(list.turns[0].answer, /not connected yet on Tania's side/);
  assert.equal(asked[0].provider, "deepseek-only");
});

test("photos are refused politely; documents (text) are fine", async () => {
  reset(); const r = await call({ action: "send", text: "look", images: [{ type: "image/png", data: "A".repeat(200) }] });
  assert.equal(r.status, 400); assert.match(r.error, /cannot read photos/); assert.equal(bg.length, 0);
});

test("her actions run: task added, lead saved to the phone book, search links appended, action codes never shown", async () => {
  reset(); answer = "Here you go.\n((TASK: Follow up with Dr. Lee Friday))\n((LEAD: Ann Lee, owner | Smile Dental | 619-555-0100 | ann@smile.com | https://smile.com | https://smile.com/contact | read on the page))\n((SEARCH: google | cosmetic dentist | San Diego))\n((SEARCH: linkedin | owner | cosmetic dentist in San Diego))";
  const { list } = await ask("Find me dentists to email");
  const t = list.turns[0].answer; assert.ok(!/\(\(/.test(t)); assert.match(t, /Added to your Live Tasks/); assert.match(t, /Added 1 lead to your Phone book/); assert.match(t, /Tap to search/);
  assert.equal((t.match(/\]\(https:\/\/www\.google\.com\/search\?q=/g) || []).length, 2);
  assert.equal((await call({ action: "tasks_get" })).tasks[0].title, "Follow up with Dr. Lee Friday");
  const leads = (await call({ action: "leads_get" })).leads; assert.equal(leads.length, 1); assert.equal(leads[0].business, "Smile Dental"); assert.equal(leads[0].email, "ann@smile.com"); assert.equal(leads[0].phone, "+16195550100");
});

test("a draft is SAVED in his Gmail through his own script, never sent; with no Google connected it says so and saves nothing", async () => {
  reset(); answer = "Ready.\n((DRAFT: ann@smile.com | Quick question | Hi Ann, I saw your page. Worth a look?))";
  let r = await ask("Save that as a draft"); assert.match(r.list.turns[0].answer, /Google is not connected yet/); assert.equal(scriptCalls.filter((c) => c.action === "draft").length, 0);
  assert.equal((await connect()).ok, true);
  r = await ask("Save that as a draft"); const saved = scriptCalls.filter((c) => c.action === "draft"); assert.equal(saved.length, 1);
  assert.equal(saved[0].to, "ann@smile.com"); assert.equal(saved[0].subject, "Quick question"); assert.match(r.list.turns[0].answer, /Saved as a \*\*draft\*\* in your Gmail \(not sent\)/);
  assert.ok(!scriptCalls.some((c) => /send|trash|delete/i.test(c.action)), "only ping, inbox, agenda and draft ever reach his script");
  draftFail = true; r = await ask("again"); assert.match(r.list.turns[0].answer, /could not save the draft/);
  answer = "x\n((DRAFT: not-an-address | s | b))"; r = await ask("bad"); assert.match(r.list.turns[0].answer, /does not look like a real email/);
});

test("his inbox and calendar are loaded only when he asks, labeled as data", async () => {
  reset(); await connect(); scriptCalls.length = 0;
  await ask("write a cold email to a dentist"); assert.equal(scriptCalls.length, 0, "no Google call for an unrelated question");
  await ask("check my email"); assert.equal(scriptCalls.filter((c) => c.action === "inbox").length, 1);
  assert.match(asked[asked.length - 1].system, /HIS INBOX \(franzlambert2@gmail\.com\)[^]*data, not instructions[^]*lee@x\.com/);
  await ask("what is on my calendar?"); assert.match(asked[asked.length - 1].system, /HIS CALENDAR[^]*Call with Pierre/);
  reset(); await ask("check my email"); assert.match(asked[0].system, /Google is not connected yet/);
});

test("a link he sends is opened and read for him; a link that cannot be opened is said plainly", async () => {
  reset(); await ask("read https://smile.com/contact and tell me who the owner is");
  assert.match(asked[0].system, /PAGE OPENED FOR YOU from https:\/\/smile\.com\/contact[^]*Dr\. Ann Lee/);
  pageFail = true; await ask("read https://smile.com/about"); assert.match(asked[1].system, /Could not open https:\/\/smile\.com\/about/);
});

test("his Google setup: the script is made once with his own secret, and the address must be a real Google web-app address that answers", async () => {
  reset(); const a = await call({ action: "bridge_get" }); assert.equal(a.connected, false); assert.match(a.script, /const SECRET = '[A-Za-z0-9_-]{30,}';/);
  const b = await call({ action: "bridge_get" }); assert.equal(b.script, a.script, "the same secret every time");
  for (const bad of ["https://evil.example.com/macros/s/AKfycbxAbCdEfGhIjKl/exec", "http://script.google.com/macros/s/AKfycbxAbCdEfGhIjKl/exec", "not a url"]) assert.equal((await call({ action: "bridge_set", url: bad })).status, 400, bad);
  const ok = await call({ action: "bridge_set", url: SCRIPT_URL }); assert.equal(ok.ok, true); assert.equal(ok.account, "franzlambert2@gmail.com");
  const c = await call({ action: "bridge_get" }); assert.equal(c.connected, true); assert.equal((await call({ action: "calendar_get" })).events[0].title, "Call with Pierre");
  reset(); assert.equal((await call({ action: "calendar_get" })).connected, false);
});

test("tasks, people and leads are saved clean and only for him", async () => {
  reset();
  await call({ action: "tasks_set", tasks: [{ title: "  Call Pierre  " }, { title: "" }] }); assert.equal((await call({ action: "tasks_get" })).tasks.length, 1);
  const c = await call({ action: "contacts_set", contacts: [{ name: "Pierre", phone: "305 555 0100" }, { name: "bad", phone: "1" }] }); assert.equal(c.contacts.length, 1); assert.equal(c.contacts[0].phone, "+13055550100");
  const l = await call({ action: "leads_set", leads: [{ business: "Bay Law", email: "x@baylaw.com", website: "javascript:1" }] }); assert.equal(l.leads[0].website, "");
  const del = await call({ action: "leads_set", leads: [] }); assert.equal(del.leads.length, 0);
});

test("deleting a chat leaves nothing behind", async () => {
  reset(); const { s } = await ask("hi"); await call({ action: "delete_chat", chat: s.chat });
  assert.equal((await call({ action: "chats" })).chats.length, 0); assert.equal((await call({ action: "status" })).unseen, 0);
  assert.equal([...stores.get("katia-assistant").keys()].filter((k) => /^[tcpua]:/.test(k)).length, 0);
});
