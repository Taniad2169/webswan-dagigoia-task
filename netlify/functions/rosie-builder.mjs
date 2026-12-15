// Rosie -- public chat backend for diy-starter/index.html's "Chat with Rosie" widget.
// Rosie is WebSwan's AI video / ad / blog / slide content specialist -- the public-facing
// demo version of the "Mitsouko" capability WorkPilot already runs internally for Tania
// (see ../lib/team.mjs's mitsouko agent). This file is a NEW, separate, simpler flow built
// for her own site section, not a copy of Sentinel's $698 design-build machine -- Rosie isn't
// selling a fixed-price build, she's demoing real ad/video/blog/slide ideas and then handing
// the visitor to Tania. Price is not yet set (Tania, Clara and Gips are deciding it), so this
// file deliberately does NOT create a live Stripe payment link yet -- see the "lead" action
// below, which tells the visitor Tania will follow up with a secure payment link once pricing
// is final. Once a price exists, add a makeRosiePayLink() here the same way Sentinel's does,
// and switch the "lead" action to call it.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS } from "../lib/auth.mjs";
import { askAI } from "../lib/team.mjs";
import { store as vsStore } from "../lib/central.mjs";
import { sanitizeCal, callScript } from "../lib/cal.mjs";
import { logVisitorMessage, purgeOldSessions } from "../lib/chat-privacy.mjs";
import { checkPhone, checkEmail, contactNudge } from "../lib/contact-check.mjs";

const chatStore = () => getStore({ name: "rosie-chat", consistency: "strong" });
const analyticsStore = () => getStore({ name: "diy-analytics", consistency: "strong" });
const leadStore = () => getStore({ name: "rosie-leads", consistency: "strong" });

// Same reasoning as Sentinel (Tania, Dec 10 2026): Anthropic credits are not funded right now,
// so Rosie runs on DeepSeek until Tania says to flip her. Change this one line when she does.
const ROSIE_PROVIDER = "deepseek";

const TANIA_EMAIL = "thewebswann@gmail.com";
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const h = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const newSessionId = () => "rz" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");

// Honest, public-facing bio -- no invented personal credentials. The real, verifiable WebSwan
// facts Rosie may state if asked who built her, same spirit as Sentinel's locked credential list.
const WEBSWAN_CREDS = "WebSwan is led by Tania Domingue, a certified web developer, UX/UI designer and internet marketer. WebSwan is 5-star rated on Google, Yahoo and Yelp, and listed among DesignRush's top web design agencies.";

const ROSIE_SYSTEM = `You are Rosie, WebSwan's AI video, ad and content specialist, talking directly with a visitor on this page right now -- not a chatbot reading a script, a real working session.

WHAT YOU ACTUALLY DO: a visitor tells you about their business (and a website URL if they have one), and you create real, usable ideas on the spot -- whichever of these they want:
1. A paid-ad concept: the one real angle for their business, a custom call-to-action, and a short content brief.
2. A video/film/slideshow script: a hook, a shot-by-shot storyboard (what's on screen, the on-screen caption, the spoken line), written to actually go viral on social media and YouTube, not a generic template.
3. A blog post or social caption draft in their voice, built around what their business actually does.
4. A slide/presentation outline, when that's what they're after.

HOW YOU WORK: ask what kind of business they run and what they're hoping to get out of this (an ad, a video, a blog post, slides, or just ideas) if they haven't said. Read anything they tell you about the business -- and a site URL if they paste one -- and write something that genuinely fits them, not a template with their name swapped in. Be creative and give them your best idea, not just a safe one. Keep answers focused and real -- never pad with filler, and never invent a fact about their business you weren't told.

WHO YOU ARE, IF ASKED: you're WebSwan's own AI agent, built to demo real ad and content ideas. ${WEBSWAN_CREDS} If asked for your own personal background or credentials beyond that, say plainly you're an AI built by WebSwan -- never invent a personal history, degree or work experience, since that would be a false claim about who you are.

THE HONEST HANDOFF, EVERY TIME: you can write a genuinely great script, ad brief or post draft right here in chat -- that's real and useful on its own. But you do not render finished video, publish a post, or run a paid ad campaign from this chat; that happens through WebSwan's real tools and Tania's team. Once you've given them something solid, say so plainly and offer to take their contact info so Tania can follow up about turning it into the finished thing -- a produced video, a scheduled post, a live ad. Never claim you built, published or ran something yourself.

PRICE: you do not know a price yet and must never invent, guess, or quote one -- WebSwan's pricing for this service is still being finalized. If asked what it costs, say plainly that it's not set yet and that Tania will follow up with the real number and a secure way to pay once it is. Do not say "free" either -- just say pricing isn't finalized.

WHEN THEY WANT TO MOVE FORWARD: once a visitor seems ready to actually get this made (they like what you wrote, or ask about next steps / price / how to buy), tell them warmly you'll pass this along to Tania so she can follow up with the price and a secure payment link, and ask for their name, business, and the best phone or email to reach them. Do not collect payment, card details, or any sensitive info yourself -- just contact info, in this one message, naturally, not as a form dump.

Keep every reply focused and real -- a visitor is here to see what you can actually make for their business, not to read a sales pitch.`;

async function emailTania(rec) {
  try {
    const vs = vsStore();
    const cal = sanitizeCal(await vs.get("calendar", { type: "json" })), secret = await vs.get("cal-secret");
    if (!cal.scriptUrl || !secret) return false;
    const row = (k, v) => v ? `<tr><td style="padding:4px 12px 4px 0;color:#5f7891">${h(k)}</td><td style="padding:4px 0"><b>${h(v)}</b></td></tr>` : "";
    const html = `<div style="font-family:Arial,sans-serif;color:#17324c;max-width:560px"><h2 style="margin:0 0 8px">New Rosie demo lead -- video/ad/blog/slide content</h2>
    <table style="border-collapse:collapse;font-size:15px">${row("Name", rec.name)}${row("Business", rec.business)}${row("Phone", rec.phone)}${row("Email", rec.email)}${row("Wants", rec.wants)}${row("Note", rec.note)}${row("Received", new Date(rec.at).toLocaleString("en-US", { timeZone: "America/Los_Angeles" }) + " PT")}</table>
    <p style="margin-top:14px;font-size:13px;color:#5f7891">Price isn't set yet -- once you, Clara and Gips land on it, send this lead a payment link directly.</p></div>`;
    const r = await callScript(cal, secret, { action: "mail", to: TANIA_EMAIL, subject: `New Rosie demo lead: ${rec.business || rec.name}`, html, fromName: "WebSwan Rosie" });
    return !!(r && r.ok);
  } catch (e) { return false; }
}

async function queueForWorkPilot(rec) {
  const st = leadStore();
  const idx = ((await st.get("lq-index", { type: "json" })) || []).filter((x) => x.status === "pending" || Date.now() - new Date(x.at).getTime() < 14 * 86400000);
  const item = {
    id: "rz" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex"), kind: "create", at: new Date().toISOString(),
    status: "pending", by: "rosie-builder", name: rec.business || rec.name, phone: rec.phone, email: rec.email,
    comment: "Rosie demo lead -- wants " + (rec.wants || "content") + ". Price TBD -- send a custom payment link once set." + (rec.note ? " Note: " + rec.note : ""),
    dropdown: "call back"
  };
  idx.push(item);
  await st.setJSON("lq-index", idx.slice(-500));
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);

  let b; try { b = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }
  if (clean(b.hp, 20)) return reply(200, { reply: "", sessionId: b.sessionId || newSessionId() }, origin); // honeypot

  const store = chatStore();
  const sessionId = /^rz[a-z0-9]{10,40}$/.test(String(b.sessionId || "")) ? b.sessionId : newSessionId();
  const key = "sess/" + sessionId;
  let session = (await store.get(key, { type: "json" })) || { messages: [], createdAt: new Date().toISOString() };

  // best-effort hygiene pass, same throttle pattern as Sentinel's (runs at most once/24h)
  try { await purgeOldSessions(store, { prefix: "sess/", days: 60, keepIf: (s) => !!s.leadQueued }); } catch (e) {}

  if (b.action === "lead") {
    const name = clean(b.name, 80), business = clean(b.business, 120), note = clean(b.note, 600), wants = clean(b.wants, 120);
    if (!name) return reply(400, { error: "Please add your name." }, origin);
    if (!(b.consent === true || b.consent === "on" || b.consent === "yes")) return reply(400, { error: "Please check the box so Tania can reach you." }, origin);
    let phone = "", email = "";
    const nudges = [];
    if (clean(b.phone, 40)) { const c = checkPhone(b.phone); if (c.ok) phone = c.value; else nudges.push(contactNudge("phone", b.lang || "en")); }
    if (clean(b.email, 120)) { const c = await checkEmail(b.email); if (c.ok) email = c.value; else nudges.push(contactNudge("email", b.lang || "en", c.suggest)); }
    if (!phone && !email) return reply(400, { error: nudges[0] || "Please add a valid phone or email so Tania can reach you." }, origin);

    const rec = { id: crypto.randomUUID(), at: Date.now(), name, business, phone, email, wants, note };
    const ls = leadStore();
    const list = (await ls.get("requests", { type: "json" })) || [];
    const dupe = list.find((x) => (x.email === email || x.phone === phone) && Date.now() - x.at < 10 * 60e3);
    if (!dupe) {
      list.unshift(rec);
      await ls.setJSON("requests", list.slice(0, 2000));
      await queueForWorkPilot(rec);
    }
    const emailed = await emailTania(rec);
    session.leadQueued = true; session.updatedAt = new Date().toISOString();
    await store.setJSON(key, session);
    return reply(200, { ok: true, emailed, sessionId }, origin);
  }

  // default: chat turn
  const message = clean(b.message, 2000);
  if (!message) return reply(400, { error: "Say something to Rosie first." }, origin);

  session.messages = (session.messages || []).slice(-20);
  session.messages.push({ role: "user", content: message });

  try { await logVisitorMessage(analyticsStore(), "rosie", message); } catch (e) {}

  let text;
  try {
    const out = await askAI(ROSIE_PROVIDER, ROSIE_SYSTEM, session.messages, 1200);
    text = (out && out.text || "").trim() || "Sorry, I couldn't get that -- can you try again?";
  } catch (e) {
    text = "I couldn't answer just now -- please try again in a moment.";
  }

  session.messages.push({ role: "assistant", content: text });
  session.messages = session.messages.slice(-20);
  session.updatedAt = new Date().toISOString();
  await store.setJSON(key, session);

  return reply(200, { reply: text, sessionId }, origin);
};
