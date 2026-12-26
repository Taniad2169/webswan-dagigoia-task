// Sentinel DIY -- public self-serve compliance-check product (Tania, Nov 28, 2026).
// A prospect types their own URL and picks a tier:
//   free   -- instant, no payment: ADA score + Cookie/privacy score only, no detail.
//   full   -- $399: unlocks every finding (ADA, cookie/privacy, HIPAA flag, bar-rule flag, why-to-fix).
//   install-- $599: no report, WebSwan installs the ADA + cookie-consent banners on their existing site.
//   bundle -- $1,099: full report AND WebSwan installs the fix (one combined price).
//   analysis-- $799 ($700 on top of the full report, so both = $1,099): full WEBSITE analysis -- broken links, SSL certificate, speed, security,
//              responsiveness, SEO (title/meta/H1/H2/schema) -- "why they are not ranking organically."
//              Separate product from the compliance tiers above; Tania, Nov 28, 2026.
// Runs the SAME real, no-network-call analyzer that powers the owner-only Technical Audit Lab
// (../../audit-lab/analyze.mjs) -- this is real scoring, not a canned demo. Unlike audit-site.mjs
// (owner-gated, Tania's own Firebase sign-in), this endpoint is public and rate-limited instead,
// since any prospect has to be able to run it from the DIY page with no login.
// Separate Blobs store ("compliance-check"), separate Stripe products from Sentinel's $698 DIY
// website build (sentinel-builder.mjs) -- nothing here touches that flow or its leads queue.
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS } from "../lib/auth.mjs";
import { analyze, analyzeSeo, sampleInternalLinks } from "../../audit-lab/analyze.mjs";
import { stateComplianceFacts } from "../lib/state-compliance-facts.mjs";
import { store as vsStore } from "../lib/central.mjs";
import { sanitizeCal, callScript } from "../lib/cal.mjs";
import { upsertAuditNote } from "../lib/sentinell-watch.mjs";

const ccStore = () => getStore({ name: "compliance-check", consistency: "strong" });
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const newSessionId = () => "cc" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const TANIA_EMAIL = "thewebswann@gmail.com";
const h = (x) => String(x == null ? "" : x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36 WebSwanComplianceCheck/1.0";

// Tier catalog -- single source of truth for price + what's unlocked, so the frontend and the
// Stripe link always agree. Prices are Tania's own, Nov 28, 2026.
const TIERS = {
  free:     { label: "Quick Test (ADA + Cookie score)",      cents: 0,      full: false, kind: "compliance" },
  full:     { label: "Full Compliance Report",                cents: 39900,  full: true,  kind: "compliance" },
  install:  { label: "Install Only (ADA + cookie banners)",   cents: 59900,  full: false, kind: "compliance" },
  bundle:   { label: "Full Report + Install",                  cents: 109900, full: true,  kind: "compliance" },
  analysis: { label: "Full Website Analysis",                  cents: 79900, full: true,  kind: "analysis" },
  // Not a scan product -- for a prospect who's ALSO buying a new WebSwan landing page (Sentinel's
  // own $698 build) and wants ADA + cookie compliance added to that build for one flat extra fee.
  // No URL check runs for this tier; picking it just pops the $399 payment link directly.
  addon399: { label: "Add ADA + Cookie Compliance to My New Page",  cents: 39900,  full: false, kind: "addon" }
};
// Tania, Dec 26 2026 (her Stripe prices): audit $399, web analysis $799, the two together $1,099. So when the analysis is added
// to a tier that already includes the full report, the analysis portion is $700, keeping the bundle at exactly $1,099.
const analysisAddCents = (tierKey) => (tierKey === "full" || tierKey === "bundle") ? 70000 : TIERS.analysis.cents;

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
  let url = startUrl, res, firstByteMs = null;
  const t0 = Date.now();
  for (let hop = 0; hop < 6; hop++) {
    await safeUrl(url.href);
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      try {
        res = await fetch(url.href, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" } });
      } catch (e) {
        // Netlify's own outbound fetch occasionally throws a bare "fetch failed" on the first hit to
        // a host (a transient connect/TLS blip, not a real reachability problem -- it reliably
        // succeeds a moment later) -- one quiet retry here saves a visitor from seeing an error on
        // a site that's actually fine.
        if (e.name === "AbortError" || ctrl.signal.aborted) throw e;
        await new Promise((r) => setTimeout(r, 350));
        res = await fetch(url.href, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" } });
      }
    } finally { clearTimeout(t); }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { url = new URL(res.headers.get("location"), url); continue; }
    break;
  }
  firstByteMs = Date.now() - t0;
  const reader = res.body.getReader(); const chunks = []; let size = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 3e6) { reader.cancel(); break; } chunks.push(value); }
  const totalMs = Date.now() - t0;
  const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
  const headers = {}; res.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  return { finalUrl: url.href, status: res.status, html, headers, timing: { firstByteMs, totalMs, bytes: size } };
}

// -- SSL certificate check -- a direct TLS handshake to the host (not the fetch() call above, which
// doesn't expose cert details), capped at 8s. Read-only, no data sent beyond SNI/ALPN.
function checkSsl(hostname) {
  return new Promise((resolve) => {
    let done = false;
    const sock = tls.connect({ host: hostname, port: 443, servername: hostname, timeout: 8000, rejectUnauthorized: false }, () => {
      if (done) return; done = true;
      const cert = sock.getPeerCertificate();
      const now = Date.now();
      const validTo = cert && cert.valid_to ? new Date(cert.valid_to).getTime() : null;
      const daysLeft = validTo ? Math.round((validTo - now) / 86400000) : null;
      resolve({
        ok: true, authorized: sock.authorized, authorizationError: sock.authorized ? null : (sock.authorizationError || "not trusted"),
        issuer: cert && cert.issuer ? (cert.issuer.O || cert.issuer.CN || "") : "", validTo: cert && cert.valid_to || null, daysLeft,
        protocol: sock.getProtocol ? sock.getProtocol() : null
      });
      sock.end();
    });
    sock.on("error", (e) => { if (done) return; done = true; resolve({ ok: false, error: e.message || "TLS handshake failed." }); });
    sock.on("timeout", () => { if (done) return; done = true; sock.destroy(); resolve({ ok: false, error: "TLS handshake timed out." }); });
  });
}

// -- Broken-link sampler -- checks a capped, sampled set of the page's own internal links (never a
// full crawl, this is a per-request public tool, not a scheduled crawler). Each HEAD/GET is itself
// SSRF-guarded the same way as the main page fetch.
async function checkBrokenLinks(html, pageUrl) {
  const candidates = sampleInternalLinks(html, pageUrl, 8);
  const results = [];
  for (const link of candidates) {
    try {
      await safeUrl(link);
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 7000);
      let res;
      try { res = await fetch(link, { method: "GET", redirect: "follow", signal: ctrl.signal, headers: { "User-Agent": UA } }); }
      finally { clearTimeout(t); }
      results.push({ url: link, status: res.status, ok: res.status < 400 });
    } catch (e) {
      results.push({ url: link, status: null, ok: false, error: e.name === "AbortError" ? "timed out" : (e.message || "failed") });
    }
  }
  return results;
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

async function makePayLink(tierKey, url, email, sessionId, addAnalysis) {
  const tier = TIERS[tierKey];
  // "combo" = the visitor picked a compliance tier (or the free one) AND also said yes to the
  // Website Analysis add-on -- one single payment link, two Stripe line items, summed by Stripe
  // itself at checkout, so they pay for both in one go rather than two separate purchases.
  const combo = !!addAnalysis && tierKey !== "analysis";
  const totalCents = tier.cents + (combo ? analysisAddCents(tierKey) : 0);
  const meta = { source: "Sentinel DIY Compliance Check", sessionId, tier: tierKey, addAnalysis: combo ? "true" : "false", siteUrl: clean(url, 200) };
  const m = (prefix) => Object.fromEntries(Object.entries(meta).map(([k, v]) => [prefix + "[" + k + "]", v]));
  const price = await stripePost("prices", {
    currency: "usd", unit_amount: String(tier.cents),
    "product_data[name]": "Sentinel DIY -- " + tier.label + " (" + clean(url, 80) + ")",
    ...m("metadata")
  });
  const lineItems = { "line_items[0][price]": price.id, "line_items[0][quantity]": "1" };
  if (combo) {
    const analysisPrice = await stripePost("prices", {
      currency: "usd", unit_amount: String(analysisAddCents(tierKey)),
      "product_data[name]": "Sentinel DIY -- Full Website Analysis (" + clean(url, 80) + ")",
      ...m("metadata")
    });
    lineItems["line_items[1][price]"] = analysisPrice.id;
    lineItems["line_items[1][quantity]"] = "1";
  }
  const params = {
    ...lineItems,
    "restrictions[completed_sessions][limit]": "1",
    ...m("metadata"),
    "after_completion[type]": "redirect",
    "after_completion[redirect][url]": PAGE_URL + "?ccpaid=" + sessionId,
    "invoice_creation[enabled]": "true",
    "invoice_creation[invoice_data][description]": tier.label + (combo ? " + Full Website Analysis" : "") + " for " + clean(url, 160) +
      ((tierKey === "analysis" || combo) ? " -- $500 of the analysis portion is credit toward a new WebSwan site build if the customer decides to rebuild." : ""),
    ...m("invoice_creation[invoice_data][metadata]")
  };
  const link = await stripePost("payment_links", params);
  let payUrl = link.url;
  if (email) { try { payUrl += (payUrl.includes("?") ? "&" : "?") + "prefilled_email=" + encodeURIComponent(clean(email, 160)); } catch (e) {} }
  return { id: link.id, url: payUrl, amount: totalCents / 100, paid: false, createdAt: new Date().toISOString() };
}
async function checkPaid(payLink) {
  if (!payLink || payLink.paid) return !!(payLink && payLink.paid);
  // expand[]=data.invoice pulls the auto-created invoice object inline so we can hand back its
  // hosted_invoice_url (Stripe's own printable/downloadable receipt page) without a second call.
  const d = await stripeGet("checkout/sessions?limit=3&status=complete&payment_link=" + encodeURIComponent(payLink.id) + "&expand[]=data.invoice");
  const s = (d.data || []).find((x) => x.payment_status === "paid");
  if (!s) return false;
  payLink.paid = true;
  payLink.paidAt = new Date((s.created || Date.now() / 1000) * 1000).toISOString();
  payLink.amountPaid = (s.amount_total || 0) / 100;
  if (s.customer_details && s.customer_details.email) payLink.payerEmail = s.customer_details.email;
  if (s.invoice && typeof s.invoice === "object") {
    payLink.receiptUrl = s.invoice.hosted_invoice_url || null;
    payLink.invoicePdf = s.invoice.invoice_pdf || null;
  }
  return true;
}

// Lets Tania know the moment a paid compliance check clears -- same best-effort mail pattern used by
// sentinel-builder.mjs and package-lead.mjs, through her own Calendar Bridge script.
// Tania, Dec 12 2026: "sentinel should give notification on everyone that ... do a compliance audit web
// analysis etc". Until now this function emailed her ONLY when a Stripe payment cleared, so a free Quick Test
// left no trace at all and a paid tier that got a link and was abandoned left no trace either -- both of those
// are leads. This drops a self-updating note into Dispatch's chat for EVERY check, the same way the DIY design
// chat already does, and the same note is refreshed (not duplicated) when the same visitor later pays.
// Never throws and never blocks the visitor: a missed note must not break their check.
async function noteAudit(snap) {
  try {
    const ts = getStore({ name: "team", consistency: "strong" });
    const chat = (await ts.get("chat-dispatch", { type: "json" })) || [];
    const next = upsertAuditNote(chat, snap, Date.now(), Date.now().toString(36) + crypto.randomBytes(4).toString("hex").slice(0, 5));
    if (next !== chat && next.length) await ts.setJSON("chat-dispatch", next);
  } catch (e) { /* a missed note must never fail the visitor's check */ }
}

async function emailTania(session, sessionId) {
  try {
    const vs = vsStore();
    const cal = sanitizeCal(await vs.get("calendar", { type: "json" })), secret = await vs.get("cal-secret");
    if (!cal.scriptUrl || !secret) return false;
    const tier = TIERS[session.tier] || {};
    const row = (k, v) => v ? `<tr><td style="padding:4px 12px 4px 0;color:#5f7891">${k}</td><td style="padding:4px 0"><b>${h(v)}</b></td></tr>` : "";
    const html = `<div style="font-family:Arial,sans-serif;color:#17324c;max-width:560px"><h2 style="margin:0 0 8px">Sentinel DIY compliance check paid -- ${h(tier.label || session.tier)}</h2>
    <table style="border-collapse:collapse;font-size:15px">${row("Site checked", session.url)}${row("Tier", tier.label)}${row("Business state", session.report && session.report.stateCompliance && session.report.stateCompliance.label)}${row("Amount", "$" + (tier.cents / 100).toFixed(2))}${row("Email", session.email || (session.payLink && session.payLink.payerEmail))}${row("Session", sessionId)}</table></div>`;
    const r = await callScript(cal, secret, { action: "mail", to: TANIA_EMAIL, subject: "Compliance check paid: " + (tier.label || session.tier) + " -- " + session.url, html, fromName: "Sentinel" });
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
    if (paidNow) {
      const t = TIERS[session.tier] || {};
      await noteAudit({ sid: sessionId, url: session.url, tier: session.tier, tierLabel: t.label, addAnalysis: !!session.addAnalysis,
        scores: session.report && session.report.scores ? { ada: session.report.scores.ada, cookie: session.report.scores.privacy, seo: session.addAnalysis || session.tier === "analysis" ? (session.report.webAnalysis && session.report.webAnalysis.seo && session.report.webAnalysis.seo.score) : undefined } : {},
        state: session.report && session.report.stateCompliance && session.report.stateCompliance.label,
        email: session.email || (session.payLink && session.payLink.payerEmail), amount: session.payLink && session.payLink.amount,
        payLinkMade: true, paid: true });
    }
    session.updatedAt = new Date().toISOString();
    await store.setJSON("sess/" + sessionId, session);
    const tier = TIERS[session.tier] || {};
    // An add-on purchase (even on a tier like "install" or "free" that has no report of its own)
    // still earns the visitor the Website Analysis portion, so gate on either.
    const deliverReport = tier.full || !!session.addAnalysis;
    return reply(200, {
      paid: !!(session.payLink && session.payLink.paid),
      report: (session.payLink && session.payLink.paid && deliverReport) ? session.report : null,
      tier: session.tier,
      addAnalysis: !!session.addAnalysis,
      receiptUrl: (session.payLink && session.payLink.receiptUrl) || null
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
    const tierKey = ["free", "full", "install", "bundle", "analysis", "addon399"].includes(body.tier) ? body.tier : "free";
    const tier = TIERS[tierKey];
    const rawUrl = clean(body.url, 300);
    const email = clean(body.email, 160);
    // addAnalysis stacks the $1,099 Website Analysis onto whichever tier they picked (including
    // free) -- "analysis" and "addon399" already have their own dedicated price, so it never
    // double-charges either of those.
    const addAnalysis = !!body.addAnalysis && tierKey !== "analysis" && tierKey !== "addon399";
    const totalCents = tier.cents + (addAnalysis ? analysisAddCents(tierKey) : 0);
    // Paid tiers need an email up front (Stripe invoice + so Tania can follow up); the free tier
    // doesn't collect anything, unless the Website Analysis add-on made this a paid purchase too.
    if (totalCents > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "An email address is needed for a paid report." }, origin);

    // The $399 add-on isn't a site check at all -- it's a flat fee tacked onto a new landing-page
    // build, so no URL and no scan is needed. Pop the payment link straight away.
    if (tierKey === "addon399") {
      const sessionId = newSessionId();
      const session = { id: sessionId, createdAt: new Date().toISOString(), url: "", tier: tierKey, email, report: null, payLink: null, emailed: false };
      try { session.payLink = await makePayLink(tierKey, "(new landing page build)", email, sessionId); }
      catch (e) { console.error("makePayLink failed:", e && e.stack || e); return reply(502, { error: "Couldn't set up payment just now -- please try again in a moment." }, origin); }
      await store.setJSON("sess/" + sessionId, session);
      // No scan runs on this tier, but someone buying the $399 compliance add-on for a new page is still a lead
      // she wants to see -- and until Dec 12 2026 this path notified her only if the payment cleared.
      await noteAudit({ sid: sessionId, url: "(no site -- add-on for a new WebSwan page)", tier: tierKey,
        tierLabel: tier.label, email, amount: session.payLink && session.payLink.amount, payLinkMade: true, paid: false });
      return reply(200, { tier: tierKey, sessionId, report: null, payLink: { url: session.payLink.url, amount: session.payLink.amount } }, origin);
    }

    if (!rawUrl) return reply(400, { error: "Enter a website address first." }, origin);

    let report, page;
    try {
      const start = await safeUrl(rawUrl);
      page = await fetchPage(start);
      if (page.status >= 400) return reply(502, { error: "That site answered with an error (" + page.status + "). It may be blocking automated checks." }, origin);
      if (!/<html|<body|<head/i.test(page.html)) return reply(502, { error: "That didn't come back as a normal web page." }, origin);
      report = analyze(page.html, page.headers, page.finalUrl, {});
      report.httpStatus = page.status;
      // Tania, Nov 28: on the Full Compliance Report (and the Report + Install bundle), show which
      // state the business is in, how hot that state is for ADA/cookie lawsuits, and the real
      // penalty exposure there -- each with a source link. Optional elsewhere, never fabricated.
      if (tierKey === "full" || tierKey === "bundle") {
        report.stateCompliance = stateComplianceFacts(body.bizState);
      }
    } catch (e) {
      const msg = e.name === "AbortError" ? "That site took too long to answer." : (e.message || "Check failed.");
      return reply(400, { error: msg }, origin);
    }

    // The Website Analysis portion is a different product from the compliance tiers above -- broken
    // links, SSL certificate, speed, security, responsiveness and SEO (why they're not ranking
    // organically), not ADA/cookie/HIPAA/bar-rule. Only computed for the dedicated "analysis" tier
    // or when the visitor said yes to the add-on, so every other tier stays fast/cheap.
    if (tierKey === "analysis" || addAnalysis) {
      const seo = analyzeSeo(page.html, report.url);
      let ssl = null;
      try { ssl = await checkSsl(new URL(report.url).hostname); } catch (e) { ssl = { ok: false, error: "Couldn't check the certificate." }; }
      let brokenLinks = [];
      try { brokenLinks = await checkBrokenLinks(page.html, report.url); } catch (e) { brokenLinks = []; }
      const brokenCount = brokenLinks.filter((l) => !l.ok).length;
      report.webAnalysis = {
        seo,
        ssl,
        brokenLinks: { checked: brokenLinks.length, broken: brokenCount, items: brokenLinks },
        performance: { firstByteMs: page.timing.firstByteMs, totalMs: page.timing.totalMs, pageSizeKB: Math.round(page.timing.bytes / 1024) },
        responsiveness: report.checks.find((c) => c.title === "Visitors can zoom on phones") || null,
        security: report.checks.filter((c) => c.area === "security")
      };
    }

    // "install" tier has no report at all -- it's purely "come install the fix on my existing
    // site," so there's nothing to gate behind a report; still runs the scan so Tania has context
    // on what needs installing, but the visitor never sees it. True free (no analysis add-on) is
    // the only path that needs no payment at all.
    if (tierKey === "free" && !addAnalysis) {
      // Keyed on the site + the day, not a fresh id: someone re-checking the same site this afternoon refreshes
      // one note rather than filling Dispatch's chat with twelve of them (the rate limiter allows 12 an hour).
      const sid = "ccfree-" + crypto.createHash("sha256").update(String(report.url) + "|" + new Date().toISOString().slice(0, 10)).digest("hex").slice(0, 14);
      await noteAudit({ sid, url: report.url, tier: "free", tierLabel: TIERS.free.label,
        scores: { ada: report.scores.ada, cookie: report.scores.privacy },
        state: report.stateCompliance && report.stateCompliance.label, email, payLinkMade: false, paid: false });
      return reply(200, { tier: tierKey, report: freeSlice(report) }, origin);
    }

    const sessionId = newSessionId();
    const session = { id: sessionId, createdAt: new Date().toISOString(), url: report.url, tier: tierKey, addAnalysis, email, report, payLink: null, emailed: false };
    try {
      session.payLink = await makePayLink(tierKey, report.url, email, sessionId, addAnalysis);
    } catch (e) {
      console.error("makePayLink failed:", e && e.stack || e);
      return reply(502, { error: "Couldn't set up payment just now -- please try again in a moment." }, origin);
    }
    await store.setJSON("sess/" + sessionId, session);
    await noteAudit({ sid: sessionId, url: report.url, tier: tierKey, tierLabel: tier.label, addAnalysis,
      scores: { ada: report.scores && report.scores.ada, cookie: report.scores && report.scores.privacy,
                seo: (addAnalysis || tierKey === "analysis") && report.webAnalysis && report.webAnalysis.seo ? report.webAnalysis.seo.score : undefined },
      state: report.stateCompliance && report.stateCompliance.label, email,
      amount: session.payLink && session.payLink.amount, payLinkMade: true, paid: false });
    const previewReport = tierKey === "analysis"
      ? { url: report.url, testedAt: report.testedAt, scores: { seo: report.webAnalysis.seo.score } }
      : addAnalysis
        ? Object.assign({}, freeSlice(report), { scores: Object.assign({}, freeSlice(report).scores, { seo: report.webAnalysis.seo.score }) })
        : freeSlice(report); // visible right away even before paying, same as the free tier
    return reply(200, {
      tier: tierKey, sessionId,
      report: previewReport,
      payLink: { url: session.payLink.url, amount: session.payLink.amount }
    }, origin);
  }

  return reply(400, { error: "Unknown request." }, origin);
};
