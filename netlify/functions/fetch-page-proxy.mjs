// Reliable server-side page fetcher for the public Cookie/ADA compliance checkers
// (WebSwan-Compliance-English-Spanish-Ad-Campaign on GitHub Pages, and its standalone copy
// inside WorkPilot). Those pages are static (no backend of their own) and used to rely on a
// chain of free public CORS-proxy services to fetch a visitor-entered URL client-side -- Tania
// reported "Could not verify" on every test (Dec 5, 2026); a live check showed every one of
// those free proxies failing or getting blocked. A server-side fetch has no CORS restriction
// at all (CORS is a browser-only rule), so this function does the fetch here instead and hands
// the raw HTML back -- no API key, no third-party service, nothing that can start requiring
// payment or rate-limiting us out from under us.
// GET /?url=<target> to match the existing client-side "race N proxies, use whichever answers
// first" code without needing to change that logic -- this function is simply the first,
// reliable entry in that list; the free proxies stay in as a fallback.
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { getStore } from "@netlify/blobs";
import { ALLOWED_ORIGINS } from "../lib/auth.mjs";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Safari/537.36 WebSwanComplianceCheck/1.0";

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
    "Cache-Control": "no-store"
  };
}
const reply = (status, body, origin, extraHeaders = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json", ...corsHeaders(origin), ...extraHeaders }
  });

// -- Same SSRF guard used by compliance-check.mjs / audit-site.mjs: no private/internal address
// can ever be fetched, since the URL comes straight from an anonymous visitor.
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
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 12000);
    try {
      try {
        res = await fetch(url.href, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" } });
      } catch (e) {
        if (e.name === "AbortError" || ctrl.signal.aborted) throw e;
        await new Promise((r) => setTimeout(r, 300));
        res = await fetch(url.href, { redirect: "manual", signal: ctrl.signal, headers: { "User-Agent": UA, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "Accept-Language": "en-US,en;q=0.9" } });
      }
    } finally { clearTimeout(t); }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { url = new URL(res.headers.get("location"), url); continue; }
    break;
  }
  if (res.status >= 400) throw new Error("HTTP " + res.status);
  const reader = res.body.getReader(); const chunks = []; let size = 0;
  while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 3e6) { reader.cancel(); break; } chunks.push(value); }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
}

export default async (req, context) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
  if (req.method !== "GET") return reply(405, { error: "Method not allowed" }, origin);

  const target = new URL(req.url).searchParams.get("url") || "";
  if (!target) return reply(400, { error: "Missing url" }, origin);

  // Rate limit by IP, shared Blobs store -- this is a public, unauthenticated fetch-anything
  // endpoint, so it needs the same abuse guard as compliance-check.mjs.
  try {
    const store = getStore({ name: "fetch-page-proxy", consistency: "strong" });
    const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "unknown";
    const hourKey = "rl/" + crypto.createHash("sha256").update(ip).digest("hex").slice(0, 16) + "/" + new Date().toISOString().slice(0, 13);
    const count = (await store.get(hourKey, { type: "json" })) || 0;
    if (count >= 40) return reply(429, { error: "Too many checks from this connection -- please try again in a bit." }, origin);
    await store.setJSON(hourKey, count + 1);
  } catch (e) { /* rate limiter is best-effort; never block a real check because Blobs hiccuped */ }

  try {
    const start = await safeUrl(target);
    const html = await fetchPage(start);
    if (!html || html.length < 50) return reply(502, { error: "Empty response from that site." }, origin);
    // The client's existing race-the-proxies code expects a plain-text HTML body (same shape as
    // the codetabs/thingproxy fallbacks), not JSON -- so it can drop straight into the list with
    // no change to its extract() logic.
    return reply(200, html, origin);
  } catch (e) {
    const msg = e.name === "AbortError" ? "That site took too long to answer." : (e.message || "Check failed.");
    return reply(400, { error: msg }, origin);
  }
};
