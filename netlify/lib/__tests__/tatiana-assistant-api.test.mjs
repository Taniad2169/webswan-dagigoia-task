import test, { mock } from "node:test";
import assert from "node:assert/strict";

// In-memory stand-ins, so the real API and worker run end to end without a network. Stores are kept PER NAME, so the test can see that Tatiana never touches another app's store.
process.env.TATIANA_POLL_MS = "3";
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
let who = "thewebswann@gmail.com";
mock.module("@netlify/blobs", { namedExports: { getStore: ({ name }) => mkStore(name) } });
mock.module(new URL("../auth.mjs", import.meta.url).href, { namedExports: {
  verifyOwner: async (req, extra = []) => { if (!who) throw new Error("no"); if (![...OWNERS, ...extra].includes(who)) throw new Error("not owner"); return who; },
  reply: (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }), cors: () => ({}) } });

// the office: Eva's chat, Mariska, the team helpers
const chats = { eva: [] }; const asked = []; const mariska = []; const notes = []; const started = []; let ready = { perplexity: true }; let finderProvider = "perplexity"; let answer = "ok";
let pageText = "Marketing Coordinator at Bay Dental. Must have: Canva, SEO, email campaigns."; let pageFail = false; let evaMute = false; let forceProvider = ""; let bizMail = { emails: [] }; let personalMail = { emails: [] }; let personalErr = "";
let evaReply = "✅ Draft saved in your Gmail to **dr@x.com**: \"Hi\" (draft d1).";
mock.module(new URL("../team.mjs", import.meta.url).href, { namedExports: {
  askAI: async (provider, system, messages) => { asked.push({ provider, system, messages }); const isFinder = /^You are the Lead Finder/.test(system); return { text: isFinder ? "1. Smile Dental | Dr. Ann Lee, owner | ann@smile.com | 619 | smile.com | smile.com/contact | confirmed" : answer, provider: isFinder ? finderProvider : (forceProvider || provider) }; },
  addMessages: async (agent, msgs) => { chats[agent] = chats[agent] || []; for (const m of msgs) chats[agent].push({ id: "m" + chats[agent].length + Math.random().toString(36).slice(2, 5), at: new Date().toISOString(), ...m }); return chats[agent].slice(); },
  history: async (agent) => (chats[agent] || []).slice(),
  readPage: async (u) => { if (pageFail) throw new Error("HTTP 403"); return { url: u, title: "Marketing Coordinator - Bay Dental", text: pageText }; },
  providerReady: () => ready } });
mock.module(new URL("../team-jobs.mjs", import.meta.url).href, { namedExports: {
  scriptCall: async () => bizMail,
  scriptCallPersonal: async () => { if (personalErr) throw new Error(personalErr); return personalMail; } } });
mock.module(new URL("../cold-email.mjs", import.meta.url).href, { namedExports: {
  coldEmailContext: async (t) => "\n\nCOLD EMAILS TODAY: 2 of 10 already handed to Eva, 8 left.",
  defaultTellMariska: async (text) => { mariska.push(text); } } });
mock.module(new URL("../agent-actions.mjs", import.meta.url).href, { namedExports: {
  scheduleMariskaNote: async (n) => { notes.push(n); return "n1"; }, deliverySlot: (d) => d,
  ptToUtc: (d, t) => new Date(d + "T" + t + ":00-08:00") } });
// Eva answers when the background job for her chat runs
mock.module(new URL("../../functions/team-daily.mjs", import.meta.url).href, { namedExports: { startJobs: async (jobs) => { started.push(...jobs); if (/^relay:eva/.test(jobs[0]) && !evaMute) setTimeout(() => chats.eva.push({ id: "reply" + Math.random().toString(36).slice(2, 6), role: "agent", text: evaReply }), 8); } } });

const bg = [];
const realFetch = globalThis.fetch;
const api = (await import("../../functions/tatiana-assistant.mjs")).default;
const worker = (await import("../../functions/tatiana-assistant-background.mjs")).default;
const call = async (body) => { const r = await api(new Request("https://x/.netlify/functions/tatiana-assistant", { method: "POST", headers: { origin: "https://taniad2169.github.io" }, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
globalThis.fetch = async (url, init) => { if (String(url).includes("tatiana-assistant-background")) { bg.push(JSON.parse(init.body)); return new Response(null, { status: 202 }); } return realFetch(url, init); };
const run = async (payload) => worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify(payload) }));
const reset = () => { forceProvider = ""; pageFail = false; bizMail = { emails: [] }; personalMail = { emails: [] }; personalErr = ""; stores.clear(); stores.set("team", new Map([["job-key", "k"]])); bg.length = 0; asked.length = 0; mariska.length = 0; notes.length = 0; started.length = 0; chats.eva = []; ready = { perplexity: true }; finderProvider = "perplexity"; who = "thewebswann@gmail.com"; };
const ask = async (text, extra = {}) => { const s = await call({ action: "send", text, ...extra }); await run(bg[bg.length - 1]); return { s, list: await call({ action: "list", chat: s.chat }) }; };

test("she answers, shows the green dot, and her chats are the same for either of Tania's two Google accounts", async () => {
  reset(); answer = "Here is your plan.";
  const { s, list } = await ask("Plan my week");
  assert.equal(list.turns[0].status, "done"); assert.equal(list.turns[0].answer, "Here is your plan.");
  who = "taniadomingue373@gmail.com";
  const chatsNow = await call({ action: "chats" }); assert.equal(chatsNow.chats.length, 1); assert.equal(chatsNow.chats[0].id, s.chat); assert.equal(chatsNow.unseen, 1);
  assert.equal(bg[0].ws, "tania", "the worker is told the workspace, never an email address");
});

test("Aleksander's login and strangers are refused; nothing of hers is readable by them", async () => {
  reset(); await ask("Private thing");
  for (const e of ["alekreid45@gmail.com", "stranger@example.com"]) { who = e; assert.equal((await call({ action: "chats" })).status, 401, e); assert.equal((await call({ action: "tasks_get" })).status, 401, e); assert.equal((await call({ action: "send", text: "x" })).status, 401, e); }
  who = null; assert.equal((await call({ action: "chats" })).status, 401);
  assert.equal((await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "wrong" }, body: "{}" }))).status, 403);
  who = "thewebswann@gmail.com";
  assert.equal((await worker(new Request("https://x/", { method: "POST", headers: { "x-job-key": "k" }, body: JSON.stringify({ ws: "alekreid45@gmail.com", chat: "20261221-000000-abcdef", id: "20261221-000000-abcdef" }) }))).status, 400, "the worker only works her workspace");
});

test("her data lives only in her own store, never in Aleksander's or the team's chat store", async () => {
  reset(); await ask("Remember this"); await call({ action: "tasks_set", tasks: [{ title: "Call Dr. Campolo" }] });
  assert.ok(usedNames.has("tatiana-assistant")); assert.ok(!usedNames.has("alek-assistant"), "never touches Aleksander's store");
  const mine = [...stores.get("tatiana-assistant").keys()];
  assert.ok(mine.every((k) => !/alekreid45/.test(k)));
  assert.ok(mine.some((k) => k === "tasks:tania") && mine.some((k) => k.startsWith("t:tania:")));
});

test("TASK lines add to her Tasks list once, and the open tasks are shown to her on the next turn", async () => {
  reset(); answer = "On it.\n((TASK: Follow up with Dr. Campolo Friday))\n((TASK: follow up with dr. campolo friday))";
  const { list } = await ask("Remember to follow up with Dr. Campolo Friday");
  assert.ok(!/\(\(TASK/.test(list.turns[0].answer)); assert.match(list.turns[0].answer, /Added to your Tasks: \*\*Follow up with Dr\. Campolo Friday\*\*/);
  const t = await call({ action: "tasks_get" }); assert.equal(t.tasks.length, 1);
  answer = "fine"; await ask("What is on my list?");
  assert.match(asked[asked.length - 1].system, /TANIA'S OPEN TASKS[\s\S]*Follow up with Dr\. Campolo Friday/);
  const done = await call({ action: "tasks_set", tasks: t.tasks.map((x) => ({ ...x, done: true })) }); assert.equal(done.tasks[0].done, true);
});

test("ASK Eva: the message lands in Eva's chat as a teammate from Tatiana, her background job starts, and Eva's answer is added to the answer", async () => {
  reset(); answer = "I wrote it.\n((ASK: Eva | to: dr@x.com; subject: Hi; body: Hello Dr.; practice: Smile Dental; contact: Dr. Ann Lee; website: smile.com; state: CA; phone: none))";
  const { list } = await ask("Write a cold email to dr@x.com at smile.com");
  assert.equal(chats.eva[0].kind, "agentmsg"); assert.equal(chats.eva[0].from, "campaign"); assert.match(chats.eva[0].text, /^📨 From Tatiana \(teammate\):/); assert.match(chats.eva[0].text, /practice: Smile Dental/);
  assert.deepEqual(started, ["relay:eva||1"], "Eva answers without bouncing back to a team chat");
  const a = list.turns[0].answer; assert.match(a, /I wrote it\./); assert.match(a, /\*\*Eva:\*\* ✅ Draft saved in your Gmail to \*\*dr@x\.com\*\*/); assert.ok(!/\(\(ASK/.test(a));
  assert.equal(asked[0].provider, "claude"); assert.match(asked[0].system, /COLD EMAILS TODAY: 2 of 10/, "she is shown today's count before she writes");
});

test("an ASK to anyone but Eva is refused and nothing is sent; an empty hand-off too", async () => {
  reset(); answer = "Sending.\n((ASK: Jonathan | write a contract))\n((ASK: Eva |))";
  const { list } = await ask("Get Jonathan to write a contract");
  assert.equal(chats.eva.length, 0); assert.deepEqual(started, []);
  assert.match(list.turns[0].answer, /only reach Eva[\s\S]*Eva was empty|only reach Eva/); assert.match(list.turns[0].answer, /message to Eva was empty/);
});

test("Eva not answering in time is said plainly, and the message stays in her chat", async () => {
  reset(); evaMute = true; process.env.TATIANA_EVA_WAIT_MS = "60"; answer = "Asking.\n((ASK: Eva | check my inbox))";
  try {
    const { list } = await ask("Check my inbox");
    assert.match(list.turns[0].answer, /Eva had not answered after a few minutes[\s\S]*team page/); assert.equal(chats.eva.length, 1, "the message is still waiting in Eva's chat");
    assert.equal(list.turns[0].status, "done", "her answer is never lost because Eva was slow");
  } finally { evaMute = false; delete process.env.TATIANA_EVA_WAIT_MS; }
});

test("REPORT tells Mariska (her standing rule for finished work), at most twice", async () => {
  reset(); answer = "Done.\n((REPORT: Finished the San Diego list: 12 leads, 9 with confirmed emails. Waiting on you to pick who gets the first emails.))\n((REPORT: second))\n((REPORT: third))";
  const { list } = await ask("Find 12 leads and tell me when done");
  assert.equal(mariska.length, 2); assert.match(mariska[0], /^📋 From Tatiana \(automatic report on a finished task\): Finished the San Diego list/);
  assert.match(list.turns[0].answer, /Told Mariska/);
});

test("a timed note for Mariska is saved only when Tania's own message names Mariska, on the half hour, inside the window", async () => {
  reset(); answer = "Set.\n((NOTIFY: Mariska | 2026-12-28 07:00 | Call Dr. Campolo))";
  let r = await ask("Remind me through Mariska Monday at 7 AM to call Dr. Campolo"); assert.equal(notes.length, 1); assert.equal(notes[0].from, "campaign"); assert.equal(notes[0].text, "Call Dr. Campolo"); assert.match(r.list.turns[0].answer, /Mariska gets this note/);
  notes.length = 0; r = await ask("Remind me Monday at 7 AM to call Dr. Campolo"); assert.equal(notes.length, 0); assert.match(r.list.turns[0].answer, /you did not ask me to notify her/);
});

test("FIND runs the Lead Finder on the live web engine and adds his list; if the web engine is off or fell back to another model, NO list is made up", async () => {
  reset(); answer = "Handing it to the Lead Finder.\n((FIND: 20 dentists in San Diego, owner or office manager, with email, phone, website))";
  let { list } = await ask("Find me 20 dentists in San Diego with emails");
  assert.match(list.turns[0].answer, /Lead Finder results[\s\S]*Smile Dental[\s\S]*smile\.com\/contact/); assert.equal(asked.filter((a) => /^You are the Lead Finder/.test(a.system)).length, 1); assert.equal(asked[asked.length - 1].provider, "perplexity");
  reset(); ready = { perplexity: false };
  ({ list } = await ask("Find me 20 dentists in San Diego with emails")); assert.match(list.turns[0].answer, /web search is not connected[\s\S]*never guess/); assert.ok(!/Smile Dental/.test(list.turns[0].answer));
  reset(); finderProvider = "claude";
  ({ list } = await ask("Find me 20 dentists in San Diego with emails")); assert.match(list.turns[0].answer, /did not answer just now[\s\S]*instead of guessing/); assert.ok(!/Smile Dental/.test(list.turns[0].answer), "a list from a model that cannot browse is thrown away");
});

test("a photo goes to Claude only; plain research goes to the web engine", async () => {
  reset(); answer = "ok";
  await ask("Find nutritionist jobs hiring near me"); assert.equal(asked[asked.length - 1].provider, "perplexity");
  await ask("Estimate this meal", { images: [{ type: "image/jpeg", data: "/9j/4AAQSkZJRgABAQEASABIAAD/" + "A".repeat(200) }] }); assert.equal(asked[asked.length - 1].provider, "claude-only");
});

test("deleting a chat leaves nothing behind, even if the worker finishes afterwards", async () => {
  reset(); const s = await call({ action: "send", text: "to be deleted" }); await call({ action: "delete_chat", chat: s.chat }); await run(bg[0]);
  assert.deepEqual([...stores.get("tatiana-assistant").keys()].filter((k) => k !== "vapid"), []);
});

test("her phone push keys and alerts are her own (workspace-scoped)", async () => {
  reset(); const k = await call({ action: "push_key" }); assert.ok(k.publicKey);
  assert.equal((await call({ action: "push_subscribe", subscription: { endpoint: "https://push.example/abc", keys: { p256dh: "a", auth: "b" } } })).ok, true);
  assert.ok(stores.get("tatiana-assistant").has("push:tania"));
});

test("check my email: she is shown the latest mail of BOTH inboxes, labeled, so LinkedIn and Alignable in the personal one are seen", async () => {
  reset(); answer = "Digest.";
  bizMail = { emails: [{ date: "Dec 22", from: "Dr Lee <lee@x.com>", subject: "Re: your audit", snippet: "Thanks, call me" }] };
  personalMail = { emails: [{ date: "Dec 22", from: "LinkedIn <jobs@linkedin.com>", subject: "5 new jobs for you", snippet: "Marketing manager" }, { date: "Dec 21", from: "Alignable <hi@alignable.com>", subject: "New message", snippet: "Hello" }] };
  await ask("Check my email, anything from LinkedIn or Alignable?");
  const sys = asked[asked.length - 1].system;
  assert.match(sys, /BUSINESS INBOX \(thewebswann@gmail\.com\)/); assert.match(sys, /Re: your audit/);
  assert.match(sys, /PERSONAL INBOX \(taniadomingue373@gmail\.com/); assert.match(sys, /5 new jobs for you/); assert.match(sys, /Alignable/);
  assert.equal(asked[asked.length - 1].provider, "claude", "an inbox check is not a web search");
  // not asked about email: nothing is read
  asked.length = 0; await ask("Plan my week"); assert.doesNotMatch(asked[0].system, /BUSINESS INBOX|PERSONAL INBOX/);
});

test("the personal inbox not being connected, or an inbox failing, is said plainly and the other inbox still shows", async () => {
  reset(); bizMail = { emails: [{ date: "Dec 22", from: "a@b.com", subject: "Hello there", snippet: "" }] };
  personalErr = "only one Gmail bridge is set up, so the personal inbox is not separate";
  await ask("check my inbox");
  let sys = asked[asked.length - 1].system;
  assert.match(sys, /Hello there/); assert.match(sys, /not connected as a separate inbox yet/);
  reset(); personalErr = "timed out"; personalMail = { emails: [] };
  await ask("anything new from linkedin?");
  sys = asked[asked.length - 1].system; assert.match(sys, /PERSONAL INBOX[^\n]*did not load \(timed out\)/); assert.match(sys, /BUSINESS INBOX[^\n]*no emails/);
});

test("a job search always runs on the live web engine, even when it also says email or resume; inbox and prospect work does not", async () => {
  reset(); answer = "Postings.";
  for (const t of ["Find me marketing jobs in Oakland and email me the best ones", "Search Indeed for remote SEO jobs and then write my resume for them", "Any new hiring for graphic designers?"]) {
    await ask(t); assert.equal(asked[asked.length - 1].provider, "perplexity", t);
  }
  for (const t of ["Check my email for LinkedIn job alerts", "Write a cold email to a dentist who is hiring a receptionist"]) {
    await ask(t); assert.equal(asked[asked.length - 1].provider, "claude", t);
  }
});

test("a job search that fell back to a model that cannot browse is thrown away, never shown as made-up postings", async () => {
  reset(); answer = "1. Acme Corp - Marketing Manager - $90k (made up)"; forceProvider = "claude";
  const { list } = await ask("Find me marketing jobs in Oakland");
  assert.match(list.turns[0].answer, /did not make up any postings/); assert.doesNotMatch(list.turns[0].answer, /Acme/);
});

test("a pasted job link is read for her and goes to the writing brain, not the job search and not the cold-email prospect reader", async () => {
  reset(); answer = "Tailored resume.";
  await ask("Tailor my resume to this job https://www.indeed.com/viewjob?jk=abc123");
  const a = asked[asked.length - 1];
  assert.equal(a.provider, "claude");
  assert.match(a.system, /JOB POSTING READ from https:\/\/www\.indeed\.com\/viewjob\?jk=abc123/);
  assert.match(a.system, /Canva, SEO, email campaigns/);
  assert.doesNotMatch(a.system, /STYLE READ/);
});

test("a job link that cannot be read says so and never guesses the posting", async () => {
  reset(); answer = "Please paste the job text."; pageFail = true;
  await ask("Write a cover letter for https://www.linkedin.com/jobs/view/123456");
  const a = asked[asked.length - 1];
  assert.match(a.system, /Could not read the job link https:\/\/www\.linkedin\.com\/jobs\/view\/123456/);
  assert.match(a.system, /paste the job text/);
  assert.doesNotMatch(a.system, /JOB POSTING READ from /);
});
