// Marblism Eva / Penny / Sonny lessons: wired once into the right brains, method only (no copied numbers or promises), WebSwan rules attached.
import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../team.mjs";
import { SEARCH_DEMAND_FOR_CONTENT, SENTINEL_CONTENT_NOTE } from "../search-demand-knowledge.mjs";
import { BLOG_LESSONS, SOCIAL_LESSONS, MARBLISM_FOR_EVA, MARBLISM_CONTENT_FOR_MONICA, MARBLISM_CONTENT_FOR_MITSOUKO } from "../marblism-content-knowledge.mjs";

const count = (hay, needle) => hay.split(needle).length - 1;

test("Eva, Monica and Mitsouko each carry their lessons exactly once, and nobody else does", () => {
  assert.equal(count(AGENTS.eva.system, "MARBLISM'S EVA, WHAT TO COPY"), 1);
  assert.equal(count(AGENTS.monica.system, "BLOG STANDARD, FROM MARBLISM'S PENNY"), 1);
  assert.equal(count(AGENTS.monica.system, "SOCIAL STANDARD, FROM MARBLISM'S SONNY"), 1);
  assert.equal(count(AGENTS.mitsouko.system, "BLOG STANDARD, FROM MARBLISM'S PENNY"), 1);
  assert.equal(count(AGENTS.mitsouko.system, "SOCIAL STANDARD, FROM MARBLISM'S SONNY"), 1);
  for (const [k, a] of Object.entries(AGENTS)) if (!["monica", "mitsouko", "sentinel"].includes(k)) assert.equal(count(a.system, "BLOG STANDARD, FROM MARBLISM'S PENNY"), 0, k);
  for (const [k, a] of Object.entries(AGENTS)) if (k !== "eva") assert.equal(count(a.system, "MARBLISM'S EVA, WHAT TO COPY"), 0, k);
});

test("the lessons copy the method, not the pages' numbers or promises", () => {
  for (const t of [BLOG_LESSONS, SOCIAL_LESSONS, MARBLISM_FOR_EVA, MARBLISM_CONTENT_FOR_MONICA, MARBLISM_CONTENT_FOR_MITSOUKO]) {
    assert.ok(!/\b(60,000|500,000|150M|40,000|1B|3x|2x|\$24|\$3,000|4\.8)\b/.test(t), "a copied statistic or price leaked in");
    assert.ok(!/guaranteed/i.test(t) || /never its promises|never promises/i.test(t), "a promise leaked in");
  }
  assert.match(BLOG_LESSONS, /never its promises, and WebSwan never promises rankings or traffic/);
  assert.match(SOCIAL_LESSONS, /nothing posts without Tania's say-so/);
  assert.match(BLOG_LESSONS, /every draft waits for Tania's approval/);
});

test("Eva never claims to book, join or send; Monica and Mitsouko carry the WebSwan rules", () => {
  assert.match(MARBLISM_FOR_EVA, /you send only when her own message tells you to/);
  assert.match(MARBLISM_FOR_EVA, /never claim to have booked a meeting or joined a call/);
  for (const t of [MARBLISM_CONTENT_FOR_MONICA, MARBLISM_CONTENT_FOR_MITSOUKO]) { assert.match(t, /say "complimentary", never "free"/); assert.match(t, /no invented reviews, testimonials or client names/); assert.match(t, /informational, not legal advice/); }
});

test("the blog standard keeps the AI-search basics: direct answer, question headings, matching Q and A, internal links", () => {
  for (const s of ["direct answer", "H2s written as the questions customers ask", "match word for word any FAQ markup", "link to one or two related pages"]) assert.ok(BLOG_LESSONS.includes(s), s);
});

test("Sentinel carries the blog and social standards once; Monica, Mitsouko and Sentinel carry the search-demand method once; nobody else does", () => {
  assert.equal(count(AGENTS.sentinel.system, "BLOG STANDARD, FROM MARBLISM'S PENNY"), 1);
  assert.equal(count(AGENTS.sentinel.system, "SOCIAL STANDARD, FROM MARBLISM'S SONNY"), 1);
  assert.equal(count(AGENTS.sentinel.system, "TANIA NAMED YOU A CONTENT CREATOR"), 1);
  for (const [k, a] of Object.entries(AGENTS)) assert.equal(count(a.system, "WHAT PEOPLE ARE SEARCHING, BY STATE AND CITY"), ["monica", "mitsouko", "sentinel"].includes(k) ? 1 : 0, k);
  assert.equal(count(AGENTS.monica.system, "TANIA NAMED YOU A CONTENT CREATOR"), 0);
});

test("the search-demand method is honest: no live search of their own, Mariska relay, no invented volumes, Upwork never scraped", () => {
  assert.match(SEARCH_DEMAND_FOR_CONTENT, /you have no live web search of your own/);
  assert.match(SEARCH_DEMAND_FOR_CONTENT, /Never invent a search volume, a ranking or a trend/);
  assert.match(SEARCH_DEMAND_FOR_CONTENT, /"TO DISPATCH:"/); assert.match(SEARCH_DEMAND_FOR_CONTENT, /"TO MARISKA:"/);
  assert.match(SEARCH_DEMAND_FOR_CONTENT, /Never scrape or automate it/);
  assert.match(SEARCH_DEMAND_FOR_CONTENT, /Never contact a poster, name one, or copy a post's sentences/);
  assert.match(SEARCH_DEMAND_FOR_CONTENT, /how freelance buyers talk, not what local customers type into Google/);
  for (const w of ["web design", "social media", "AI agents", "phone and web apps", "Google Trends", "Business Profile search terms", "Search Console"]) assert.ok(SEARCH_DEMAND_FOR_CONTENT.includes(w), w);
  assert.ok(!/\b\d{1,3}(,\d{3})+\b/.test(SEARCH_DEMAND_FOR_CONTENT), "no invented volumes");
  assert.match(SENTINEL_CONTENT_NOTE, /write it as a draft for her approval/);
});
