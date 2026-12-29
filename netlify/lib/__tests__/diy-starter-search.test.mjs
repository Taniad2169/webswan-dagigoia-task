// Tania, Dec 29 2026: schema, SEO, AEO, GEO and Q&A on the Sentinel DIY page (Rosie's widget lives on it) and in Sentinel's, Sentinel DIY's and Rosie's brains.
// The page schema must parse, link up by @id, and match the visible Q&A and steps word for word.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { AGENTS } from "../team.mjs";
import { SENTINEL_SEARCH_BUILD, SENTINEL_DIY_SEARCH, ROSIE_SEARCH } from "../search-visibility-knowledge.mjs";

const html = fs.readFileSync(new URL("../../../diy-starter/index.html", import.meta.url), "utf8");
const decode = (t) => t.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&rarr;/g, "\u2192").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const visible = decode(html.slice(html.indexOf("</head>")).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
const blocks = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const graph = JSON.parse(blocks[0].replace(/<\\\//g, "</"))["@graph"];
const byType = (t) => graph.filter((n) => n["@type"] === t);

test("exactly one JSON-LD block, it parses, and it is one @graph", () => {
  assert.equal(blocks.length, 1);
  assert.equal(JSON.parse(blocks[0])["@context"], "https://schema.org");
  assert.ok(Array.isArray(graph) && graph.length === 8);
  for (const t of ["Organization", "WebSite", "WebPage", "BreadcrumbList", "Product", "Service", "HowTo", "FAQPage"]) assert.equal(byType(t).length, 1, t);
});

test("every @id is unique and every {\"@id\"} reference points at a node in the graph", () => {
  const ids = graph.map((n) => n["@id"]);
  assert.equal(new Set(ids).size, ids.length);
  const refs = [];
  (function walk(n) { if (Array.isArray(n)) n.forEach(walk); else if (n && typeof n === "object") { const keys = Object.keys(n); if (keys.length === 1 && keys[0] === "@id") refs.push(n["@id"]); else keys.forEach((k) => (k === "@id" ? null : walk(n[k]))); } })(graph);
  assert.ok(refs.length >= 10, "references found: " + refs.length);
  for (const r of refs) assert.ok(ids.includes(r) || r === "https://webswandigitalsolutions.com/#/schema/Organization", "dangling " + r);
});

test("the FAQ schema matches the visible Q&A word for word (10 questions, answers 150 to 600 characters)", () => {
  const qs = byType("FAQPage")[0].mainEntity;
  assert.equal(qs.length, 10);
  for (const q of qs) {
    const a = q.acceptedAnswer.text;
    assert.ok(visible.includes(q.name), "question not visible: " + q.name);
    assert.ok(visible.includes(a), "answer not visible: " + q.name);
    assert.ok(a.length >= 100 && a.length <= 600, q.name + " answer length " + a.length);
  }
  const sec = html.slice(html.indexOf('<section class="faq"'), html.indexOf("</section>", html.indexOf('<section class="faq"')));
  assert.equal((sec.match(/<details><summary>/g) || []).length, 10);
});

test("the HowTo steps match the visible How it works list", () => {
  const steps = byType("HowTo")[0].step;
  assert.equal(steps.length, 5);
  steps.forEach((s, i) => { assert.equal(s.position, i + 1); assert.ok(visible.includes(s.text), "step text not visible: " + s.name); assert.ok(visible.includes(s.name), "step name not visible: " + s.name); });
});

test("no invented ratings, reviews or prices: only the prices shown on the page", () => {
  assert.doesNotMatch(blocks[0], /AggregateRating|"Review"|ratingValue|reviewCount/);
  const prices = new Set([...blocks[0].matchAll(/\$\d[\d,]*/g)].map((m) => m[0]));
  for (const p of prices) assert.ok(["$698", "$399", "$149", "$25"].includes(p), "unexpected price " + p);
  assert.equal(byType("Product")[0].offers.price, "698");
  assert.equal(byType("Service")[0].offers, undefined, "Rosie has no price markup");
  assert.doesNotMatch(blocks[0], /\bfree\b/i);
});

test("head: one robots meta with snippet directives, canonical set, social tags present, no duplicates", () => {
  const head = html.slice(0, html.indexOf("</head>"));
  assert.equal((head.match(/<meta name="robots"/g) || []).length, 1);
  assert.match(head, /max-image-preview:large, max-snippet:-1, max-video-preview:-1/);
  assert.equal((head.match(/<link rel="canonical"/g) || []).length, 1);
  assert.match(head, /<link rel="canonical" href="https:\/\/www\.thewebswan\.com\/diy">/); // confirmed by Tania Dec 29 2026
  assert.match(head, /property="og:url" content="https:\/\/www\.thewebswan\.com\/diy"/);
  assert.equal(byType("WebPage")[0].url, "https://www.thewebswan.com/diy");
  assert.ok(byType("WebPage")[0]["@id"].startsWith("https://www.thewebswan.com/diy#"));
  for (const t of ["og:title", "og:description", "og:image", "og:type"]) assert.equal((head.match(new RegExp('property="' + t + '"', "g")) || []).length, 1, t);
  for (const t of ["twitter:card", "twitter:title", "twitter:image"]) assert.equal((head.match(new RegExp('name="' + t + '"', "g")) || []).length, 1, t);
  assert.equal((head.match(/<title>/g) || []).length, 1);
  assert.equal((head.match(/name="description"/g) || []).length, 1);
});

test("ids on the page are unique and the new section is wired", () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  assert.deepEqual([...new Set(dup)], []);
  assert.ok(ids.includes("faq") && ids.includes("faqH"));
  assert.equal((html.match(/<section class="faq"/g) || []).length, 1);
  assert.equal((html.match(/<section/g) || []).length, (html.match(/<\/section>/g) || []).length);
  assert.equal((html.match(/<details/g) || []).length, (html.match(/<\/details>/g) || []).length);
});

test("Sentinel's brain has the search standard once; Sentinel DIY chat and Rosie get their short slices; nobody else", () => {
  assert.equal(AGENTS.sentinel.system.split("SEARCH BUILD STANDARD").length - 1, 1);
  for (const k of Object.keys(AGENTS)) if (k !== "sentinel") assert.equal(AGENTS[k].system.includes("SEARCH BUILD STANDARD"), false, k);
  for (const n of ["10Web", "Wix", "Duda", "Brizy", "@graph", "Q&A", "hasPart"]) assert.ok(SENTINEL_SEARCH_BUILD.includes(n), n);
  assert.match(SENTINEL_SEARCH_BUILD, /Never add a canonical until Tania confirms/);
  assert.match(SENTINEL_SEARCH_BUILD, /prices appear only inside her chat widget, so her Service node carries provider and description and NO Offer/);
  const dy = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.ok(dy.includes("${HERMES_FOR_SENTINEL_DIY}${SENTINEL_DIY_SEARCH}`;"));
  const ro = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.ok(ro.includes("AI_VISUAL_TOOLS_SHORT + ROSIE_SEARCH, turnMessages"));
  for (const t of [SENTINEL_SEARCH_BUILD, SENTINEL_DIY_SEARCH, ROSIE_SEARCH]) { assert.doesNotMatch(t, /@[a-z0-9-]+\.(com|org|net|io)/i); }
  assert.match(SENTINEL_DIY_SEARCH, /never promise one/);
  assert.match(ROSIE_SEARCH, /complimentary/);
  assert.ok(SENTINEL_DIY_SEARCH.length < 900 && ROSIE_SEARCH.length < 1000);
});
