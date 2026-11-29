// Sentinell DIY -- public self-serve compliance-check product (Tania, Nov 28, 2026).
// A prospect types their own URL and picks a tier:
//   free   -- instant, no payment: ADA score + Cookie/privacy score only, no detail.
//   full   -- $799: unlocks every finding (ADA, cookie/privacy, HIPAA flag, bar-rule flag, why-to-fix).
//   install-- $599: no report, WebSwan installs the ADA + cookie-consent banners on their existing site.
//   bundle -- $1,099: full report AND WebSwan installs the fix (one combined price).
// Runs the SAME real, no-network-call analyzer that powers the owner-only Technical Audit Lab
// (../../audit-lab/analyze.mjs) -- this is real scoring, not a canned demo. Unlike audit-site.mjs
// (owner-gated, Tania's own Firebase sign-in), this endpoint is public and rate-limited instead,
// since any prospect has to be able to run it from the DIY page with no login.
// Separate Blobs store ("compliance-check"), separate Stripe products from Sentinell's $698 DIY
// website build (sentinel-builder.mjs) -- nothing here touches that flow or its leads queue.
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS } from "../lib/auth.mjs";
import { analyze } from "../../audit-lab/analyze.mjs";
import { store as vsStore } from "../lib/central.mjs";
import { sanitizeCal, callScript } from "../lib/cal.mjs";

const ccStore = () => getStore({ name: "compliance-check", consistency: "strong" });
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const newSessionId = () => "cc" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const TANIA_EMAIL = "thewebswann@gmail.com";
const h = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36 WebSwanComplianceCheck/1.0";

// Tier catalog -- single source of truth for price + what's unlocked, so the frontend and the
// Stripe link always agree. Prices are Tania's own, Nov 28, 2026.
const TIERS = {
  free:    { label: "Quick Test (ADA + Cookie score)",       cents: 0,      full: false },
  full:    { label: "Full Compliance Report",                 cents: 79900,  full: true },
  install: { label: "Install Only (ADA + cookie banners)",    cents: 59900,  full: false },
  bundle:  { label: "Full Report + Install",                   cents: 109900, full: true }
};

// -- SSRF-safe fetch, same safety rules as audit-site.mjs (owner tool), since this one is public and
// the URL comes straight from an anonymous visitor -- no private/internal address can ever be scanned.
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
}
async function safeUrl(raw) {
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); } catch (e) { throw new Error("That doesn't look like a website address."); }
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http and https websites can be checked.");
  if (u.username || u.password) throw new Error("Website addresses with logins can't be checked.");
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(u.hostname)) throw new Error("That address can't be checked.");
  const addrs = net.isIP(u.hostname) ? [u.hostname] : (await dns.lookup(u.hostname, { all: true })).map((x) => x.address);
  if (!addrs.length || addrs.some(isPrivateIp)) throw new Error("That address can't be checked.");
  return u;
}
async function fetchPage(startUrl) {
  let url = startUrl, res;
  for (let hop = 0; hop < 6; hop++) {
    await safeUrl(url.href);
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
    try { res = await fetch(url.href, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" } }); }
    finally { clearTimeout(t); }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { url = new URL(res.headers.get("location"), url); continue; }
    break;
  }
  const reader = res.body.getReader(); const chunks = []; let size = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 3e6) { reader.cancel(); break; } chunks.push(value); }
  const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
  const headers = {}; res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  return { finalUrl: url.href, status: res.status, html, headers };
}

// What the FREE tier is allowed to see: only the ADA score + a cookie/privacy score, nothing else --
// no itemized findings, no vendor list, no HIPAA/bar-rule detail, no "why" behind either number.
function freeSlice(report) {
  return { url: report.url, testedAt: report.testedAt, scores: { ada: report.scores.ada, cookie: report.scores.privacy } };
}

// -- Stripe (Tania's own account; STRIPE_SECRET_KEY already set in Netlify) --------------------------
async function stripePost(path, params) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe key not set");
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString()
  });
  const d = await r.json();
  if (!r.ok) throw new Error((d.error && d.error.message) || "Stripe error");
  return d;
}
async function stripeGet(path) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe key not set");
  const r = await fetch("https://api.stripe.com/v1/" + path, { headers: { Authorization: "Bearer " + key } });
  const d = await r.json();
  if (!r.ok) throw new Error((d.error && d.error.message) || "Stripe error");
  return d;
}
const PAGE_URL = "https://taniad2169.github.io/webswan-dagigoia-task/diy-starter/";

async function makePayLink(tierKey, url, email, sessionId) {
  const tier = TIERS[tierKey];
  const meta = { source: "Sentinell DIY Compliance Check", sessionId, tier: tierKey, siteUrl: clean(url, 200) };
  const m = (prefix) => Object.fromEntries(Object.entries(meta).map(([k, v]) => [prefix + "[" + k + "]", v]));
  const price = await stripePost("prices", {
    currency: "usd", unit_amount: String(tier.cents),
    "product_data[name]": "Sentinell DIY -- " + tier.label + " (" + clean(url, 80) + ")",
    ...m("metadata")
  });
  const params = {
    "line_items[0][price]": price.id, "line_items[0][quantity]": "1",
    "restrictions[completed_sessions][limit]": "1",
    ...m("metadata"),
    "after_completion[type]": "redirect",
    "after_completion[redirect][url]": PAGE_URL + "?ccpaid=" + sessionId,
    "invoice_creation[enabled]": "true",
    "invoice_creation[invoice_data][description]": tier.label + " for " + clean(url, 160),
    ...m("invoice_creation[invoice_data][metadata]")
  };
  const link = await stripePost("payment_links", params);
  let payUrl = link.url;
  if (email) { try { payUrl += (payUrl.includes("?") ? "&" : "?") + "prefilled_email=" + encodeURIComponent(clean(email, 160)); } catch (e) {} }
  return { id: link.id, url: payUrl, amount: tier.cents / 100, paid: false, createdAt: new Date().toISOString() };
}
async function checkPaid(payLink) {
  if (!payLink || payLink.paid) return !!(payLink && payLink.paid);
  const d = await stripeGet("checkout/sessions?limit=3&status=complete&payment_link=" + encodeURIComponent(payLink.id));
  const s = (d.data || []).find((x) => x.payment_status === "paid");
  if (!s) return false;
  payLink.paid = true;
  payLink.paidAt = new Date((s.created || Date.now() / 1000) * 1000).toISOString();
  payLink.amountPaid = (s.amount_total || 0) / 100;
  if (s.customer_details && s.customer_details.email) payLink.payerEmail = s.customer_details.email;
  return true;
}

// Lets Tania know the moment a paid compliance check clears -- same best-effort mail pattern used by
// sentinel-builder.mjs and package-lead.mjs, through her own Calendar Bridge script.
async function emailTania(session, sessionId) {
  try {
    const vs = vsStore();
    const cal = sanitizeCal(await vs.get("calendar", { type: "json" })), secret = await vs.get("cal-secret");
    if (!cal.scriptUrl || !secret) return false;
    const tier = TIERS[session.tier] || {};
    const row = (k, v) => v ? `<tr><td style="padding:4px 12px 4px 0;color:#5f7891">${k}</td><td style="padding:4px 0"><b>${h(v)}</b></td></tr>` : "";
    const html = `<div style="font-family:Arial,sans-serif;color:#17324c;max-width:560px"><h2 style="margin:0 0 8px">Sentinell DIY compliance check paid -- ${h(tier.label || session.tier)}</h2>
    <table style="border-collapse:collapse;font-size:15px">${row("Site checked", session.url)}${row("Tier", tier.label)}${row("Amount", "$" + (tier.cents / 100).toFixed(2))}${row("Email", session.email || (session.payLink && session.payLink.payerEmail))}${row("Session", sessionId)}</table></div>`;
    const r = await callScript(cal, secret, { action: "mail", to: TANIA_EMAIL, subject: "Compliance check paid: " + (tier.label || session.tier) + " -- " + session.url, html, fromName: "Sentinell" });
    return !!(r && r.ok);
  } catch (e) { return false; }
}

export default async (req, context) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  let body; try { body = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }

  const store = ccStore();

  // Polled by the frontend after sending the visitor to Stripe -- never trusts the client's own
  // claim of payment, always re-checks with Stripe. Once paid, the full report (already computed
  // at scan time) gets handed back for the first time.
  if (body.action === "checkPayment") {
    const sessionId = clean(body.sessionId, 60);
    const session = sessionId ? await store.get("sess/" + sessionId, { type: "json" }) : null;
    if (!session || !session.payLink) return reply(200, { paid: false }, origin);
    let paidNow = false;
    try { paidNow = await checkPaid(session.payLink); } catch (e) { console.error("checkPaid failed:", e && e.stack || e); }
    if (paidNow && !session.emailed) { try { await emailTania(session, sessionId); session.emailed = true; } catch (e) {} }
    session.updatedAt = new Date().toISOString();
    await store.setJSON("sess/" + sessionId, session);
    const tier = TIERS[session.tier] || {};
    return reply(200, {
      paid: !!(session.payLink && session.payLink.paid),
      report: (session.payLink && session.payLink.paid && tier.full) ? session.report : null,
      tier: session.tier
    }, origin);
  }

  if (body.hp) return reply(200, { error: "Bad request." }, origin); // bot honeypot

  // -- rate limit, by IP, shared across free + paid scans so this can't be used to hammer arbitrary
  // third-party sites -----------------------------------------------------------------------------
  const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "unknown";
  const hourKey = "rl/" + crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16) + "/" + new Date().toISOString().slice(0, 13);
  const count = (await store.get(hourKey, { type: "json" })) || 0;
  if (count >= 12) return reply(429, { error: "Too many checks from this connection -- please try again in a bit." }, origin);
  await store.setJSON(hourKey, count + 1);

  if (body.action === "scan") {
    const tierKey = ["free", "full", "install", "bundle"].includes(body.tier) ? body.tier : "free";
    const tier = TIERS[tierKey];
    const rawUrl = clean(body.url, 300);
    const email = clean(body.email, 160);
    if (!rawUrl) return reply(400, { error: "Enter a website address first." }, origin);
    // Paid tiers need an email up front (Stripe invoice + so Tania can follow up); the free tier
    // doesn't collect anything.
    if (tier.cents > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "An email address is needed for a paid report." }, origin);

    let report;
    try {
      const start = await safeUrl(rawUrl);
      const page = await fetchPage(start);
      if (page.status >= 400) return reply(502, { error: "That site answered with an error (" + page.status + "). It may be blocking automated checks." }, origin);
      if (!/<html|<body|<head/i.test(page.html)) return reply(502, { error: "That didn't come back as a normal web page." }, origin);
      report = analyze(page.html, page.headers, page.finalUrl, {});
      report.httpStatus = page.status;
    } catch (e) {
      const msg = e.name === "AbortError" ? "That site took too long to answer." : (e.message || "Check failed.");
      return reply(400, { error: msg }, origin);
    }

    // "install" tier has no report at all -- it's purely "come install the fix on my existing
    // site," so there's nothing to gate behind a report; still runs the scan so Tania has context
    // on what needs installing, but the visitor never sees it.
    if (tierKey === "free") {
      return reply(200, { tier: tierKey, report: freeSlice(report) }, origin);
    }

    const sessionId = newSessionId();
    const session = { id: sessionId, createdAt: new Date().toISOString(), url: report.url, tier: tierKey, email, report, payLink: null, emailed: false };
    try {
      session.payLink = await makePayLink(tierKey, report.url, email, sessionId);
    } catch (e) {
      console.error("makePayLink failed:", e && e.stack || e);
      return reply(502, { error: "Couldn't set up payment just now -- please try again in a moment." }, origin);
    }
    await store.setJSON("sess/" + sessionId, session);
    return reply(200, {
      tier: tierKey, sessionId,
      report: freeSlice(report), // visible right away even before paying, same as the free tier
      payLink: { url: session.payLink.url, amount: session.payLink.amount }
    }, origin);
  }

  return reply(400, { error: "Unknown request." }, origin);
};
