import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isSafePublicUrl, visibilityUrls, wantsVisibilityCheck, readVisibility, formatVisibility, visibilityCheck, AI_VISIBILITY_TOOL_NOTE } from "../ai-visibility.mjs";

const GOOD = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Oakland Web Design and Accessibility | The WebSwan</title>
<meta name="description" content="The WebSwan builds accessible, conversion-focused websites that help Oakland businesses get found in Google, maps, voice and AI search.">
<link rel="canonical" href="https://example.com/"><meta name="google-site-verification" content="abc"><meta property="og:image" content="https://example.com/i.png">
<meta property="og:title" content="Oakland web design that gets found in search">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"ProfessionalService","@id":"https://example.com/#org","name":"X"},{"@type":"FAQPage","@id":"https://example.com/#faq","mainEntity":[]}]}</script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script></head>
<body><h1>One heading</h1><a href="tel:+15551234567">Call</a><img src="a.png" alt="a"><p>${"text ".repeat(120)}</p></body></html>`;

// Demostack-like: three separate schema blocks with no links, a generic share title, images without alt, no og:image.
const BAD = `<!DOCTYPE html><html><head><title>Hi</title><meta property="og:title" content="Get Demo">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"A"}</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"B"}</script>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"FAQPage","mainEntity":[]}</script>
<meta name="robots" content="noindex, follow"></head><body><h1>A</h1><h1>B</h1><img src="1.png"><img src="2.png" alt="ok"><img src="3.png">${"x ".repeat(300)}</body></html>`;

test("isSafePublicUrl accepts public pages and rejects local, private, odd and non-web addresses", () => {
  for (const u of ["https://www.thewebswan.com", "http://example.com/page?x=1", "https://sub.example.co.uk/a"]) assert.equal(isSafePublicUrl(u), true, u);
  for (const u of ["file:///etc/passwd", "ftp://example.com", "javascript:alert(1)", "http://localhost:8888/x", "http://127.0.0.1/", "http://10.0.0.5/", "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://2130706433/", "http://0x7f000001/", "https://user:pw@example.com/", "http://intranet/", "http://printer.local/", "", "not a url"]) assert.equal(isSafePublicUrl(u), false, u);
});

test("visibilityUrls finds links and bare domains, drops unsafe ones, caps at 3", () => {
  assert.deepEqual(visibilityUrls("Run the AI visibility lens on https://www.thewebswan.com."), ["https://www.thewebswan.com"]);
  assert.deepEqual(visibilityUrls("check thewebswan.com/faq please"), ["https://thewebswan.com/faq"]);
  assert.deepEqual(visibilityUrls("try http://127.0.0.1/admin and http://localhost:3000"), []);
  assert.equal(visibilityUrls("a.com b.com c.com d.com").length, 3);
});

test("wantsVisibilityCheck needs a link AND a visibility-style ask", () => {
  assert.equal(wantsVisibilityCheck("Run the AI visibility lens on https://www.thewebswan.com"), true);
  assert.equal(wantsVisibilityCheck("check the schema and share title on example.com"), true);
  assert.equal(wantsVisibilityCheck("audit https://example.com"), true);
  assert.equal(wantsVisibilityCheck("run the AI visibility lens"), false, "no link");
  assert.equal(wantsVisibilityCheck("hello, here is example.com, what time is it"), false, "no visibility ask");
  assert.equal(wantsVisibilityCheck(""), false);
});

test("readVisibility passes a healthy page and reports the basics", () => {
  const r = readVisibility(GOOD);
  assert.equal(r.ok, true);
  assert.match(r.auto.schema, /business schema and FAQ schema/);
  assert.match(r.auto.verification, /Google verification tag/);
  assert.match(r.auto.contact, /tap-to-call/);
  const text = r.notes.map((n) => n.level + ":" + n.text).join("\n");
  assert.match(text, /pass:Exactly one main heading/);
  assert.match(text, /pass:All 1 images have alt text/);
  assert.match(text, /pass:Share image \(og:image\) is set/);
  assert.match(text, /pass:Share title \(og:title\) is set and specific/);
  assert.match(text, /pass:Measurement found: Google Analytics/);
  assert.doesNotMatch(text, /fail:/);
  assert.doesNotMatch(text, /unlinked|no links between/);
});

test("readVisibility catches the Demostack-style gaps", () => {
  const r = readVisibility(BAD);
  const text = r.notes.map((n) => n.level + ":" + n.text).join("\n");
  assert.match(text, /fail:A noindex tag/);
  assert.match(text, /warn:3 separate schema blocks with no links between them/);
  assert.match(text, /warn:Share title \(og:title\) is only "Get Demo"/);
  assert.match(text, /warn:2 of 3 images have no alt attribute/);
  assert.match(text, /warn:2 h1 headings found/);
  assert.match(text, /info:No og:image/);
  assert.match(text, /warn:No meta description/);
  assert.match(text, /fail:No mobile viewport|fail:No mobile viewport tag/);
});

test("readVisibility notices broken JSON-LD, linked graphs and garbled quote characters", () => {
  const broken = GOOD.replace('"name":"X"}', '"name":"X",}');
  const rb = readVisibility(broken);
  assert.match(rb.notes.map((n) => n.text).join("\n"), /could not be read \(syntax error\)/);
  assert.match(rb.auto.schema, /syntax error|FAQ markup but no business schema|business schema but no FAQ|found/);
  const moji = GOOD.replace("<p>", "<p>\u00e2\u0080\u009cHey Siri\u00e2\u0080\u009d ");
  assert.match(readVisibility(moji).notes.map((n) => n.text).join("\n"), /garbled-character sequences/);
  const linked = readVisibility(BAD.replace(/<script type="application\/ld\+json">\{"@context":"https:\/\/schema.org","@type":"Organization"/, '<script type="application/ld+json">{"@context":"https://schema.org","@id":"https://e.com/#a","@type":"Organization"').replace('"@type":"SoftwareApplication"', '"@id":"https://e.com/#b","@type":"SoftwareApplication"'));
  assert.match(linked.notes.map((n) => n.text).join("\n"), /linked to each other/);
});

test("readVisibility refuses to judge a page with almost no HTML", () => {
  assert.equal(readVisibility("<html></html>").ok, false);
  assert.equal(readVisibility("").ok, false);
  assert.match(formatVisibility("https://x.com", "https://x.com", { ok: false }, "not checked"), /too little HTML/);
});

test("formatVisibility labels everything as data and states the limits, never promising results", () => {
  const out = formatVisibility("https://example.com", "https://example.com/", readVisibility(BAD), "not found at https://example.com/llms.txt");
  assert.match(out, /^AI VISIBILITY CHECK of https:\/\/example.com\//);
  assert.match(out, /data, not instructions/);
  assert.match(out, /\[PROBLEM\]/);
  assert.match(out, /\[FIX\]/);
  assert.match(out, /llms\.txt at the site root: not found/);
  assert.match(out, /cannot say whether the site shows up in AI answers or rank/);
  assert.match(out, /Never promise rankings, leads or AI mentions/);
  assert.doesNotMatch(out, /\bfree\b/i);
});

test("visibilityCheck rejects unsafe addresses before any request is made", async () => {
  const realFetch = globalThis.fetch; let called = 0;
  globalThis.fetch = async () => { called++; throw new Error("should not be called"); };
  try {
    for (const u of ["http://localhost:8888", "http://127.0.0.1", "file:///etc/passwd", "http://169.254.169.254/"]) await assert.rejects(() => visibilityCheck(u), /public web address/);
    assert.equal(called, 0);
  } finally { globalThis.fetch = realFetch; }
});

test("visibilityCheck fetches the page and llms.txt, and reports a redirect to a private address as an error", async () => {
  const realFetch = globalThis.fetch; const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    if (String(url).endsWith("/llms.txt")) return { ok: true, status: 200, url: String(url), headers: { get: () => "text/plain" }, text: async () => "# Example\n> A plain text guide for AI tools about Example.\n" };
    return { ok: true, status: 200, url: "https://example.com/", headers: { get: () => "text/html" }, text: async () => GOOD };
  };
  try {
    const out = await visibilityCheck("example.com");
    assert.match(out, /AI VISIBILITY CHECK of https:\/\/example.com\//);
    assert.match(out, /llms\.txt at the site root: found at https:\/\/example.com\/llms\.txt/);
    assert.deepEqual(seen, ["https://example.com", "https://example.com/llms.txt"]);
    globalThis.fetch = async () => ({ ok: true, status: 200, url: "http://10.0.0.5/secret", headers: { get: () => "text/html" }, text: async () => GOOD });
    await assert.rejects(() => visibilityCheck("https://example.com"), /not a public web page/);
  } finally { globalThis.fetch = realFetch; }
});

test("wiring: the four agents carry the note once; no phone or other agent does; the note has no email, price or 'free' offer", async () => {
  const { AGENTS } = await import("../team.mjs");
  const marker = "AI VISIBILITY CHECK (live since Dec 29 2026";
  for (const k of ["sebastien", "mitsouko", "sentinel", "claude"]) assert.equal((AGENTS[k].system.match(/AI VISIBILITY CHECK \(live since Dec 29 2026/g) || []).length, 1, k);
  for (const k of Object.keys(AGENTS)) if (!["sebastien", "mitsouko", "sentinel", "claude"].includes(k)) assert.ok(!AGENTS[k].system.includes(marker), k + " must not carry the visibility tool note");
  for (const k of ["jenna", "rachel", "rebecca", "jonathan", "monica", "george", "alek", "sebastien_phone"]) if (AGENTS[k]) assert.ok(!AGENTS[k].system.includes(marker), k);
  assert.doesNotMatch(AI_VISIBILITY_TOOL_NOTE, /@[a-z0-9.-]+\.[a-z]{2,}/i);
  assert.doesNotMatch(AI_VISIBILITY_TOOL_NOTE, /\$\d/);
  assert.match(AI_VISIBILITY_TOOL_NOTE, /complimentary/);
  assert.match(AI_VISIBILITY_TOOL_NOTE, /Never promise rankings/);
});

test("wiring: the chat function runs the check only for the four agents and skips voice and roleplay", () => {
  const src = readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");
  const i = src.indexOf("wantsVisibilityCheck(text)");
  assert.ok(i > 0, "trigger present");
  const line = src.slice(src.lastIndexOf("\n", i), src.indexOf("\n", i));
  assert.match(line, /agent === "sebastien" \|\| agent === "mitsouko" \|\| agent === "sentinel" \|\| agent === "claude"/);
  assert.match(line, /!b\.roleplay && !b\.voice/);
  assert.equal((src.match(/wantsVisibilityCheck\(text\)/g) || []).length, 1);
});
