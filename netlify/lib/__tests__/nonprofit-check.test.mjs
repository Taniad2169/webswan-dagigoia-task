import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { scoreNonprofitSite, ratingFor, NP_TOTAL, NP_NOTE, isPrivateIp, assertPublicUrl, fetchSiteHtml } from "../nonprofit-check.mjs";

const GOOD = `<html><head><title>Hope Kitchen</title><meta name="viewport" content="width=device-width"></head><body>
<h1>Hope Kitchen</h1><p>Our mission: feeding families. About us. Our impact report shows results and testimonials.</p>
<p>Hope Kitchen Inc is a registered 501(c)(3) nonprofit (EIN: 12-3456789). Gifts are tax-deductible to the extent allowed by law.</p>
<p>Registered with the Florida Division of Consumer Services. 123 Main Street, Orlando, FL 32801 | (407) 555-0100 | <a href="mailto:info@hopekitchen.org">info@hopekitchen.org</a></p>
<a href="/board">Board of Directors</a> <a href="/financials">Form 990 and annual report</a> <a href="/donate">Donate</a> Give monthly. Powered by Donorbox. Candid seal.
<a href="/privacy">Privacy Policy</a> We never sell donor lists. <a href="/accessibility">Accessibility statement</a> <div class="cookie-consent">We use cookies</div>
<img src="a.jpg" alt="Volunteers serving meals"><a href="/state-disclosures">State Disclosures</a></body></html>`;
const BAD = `<html><head><title>x</title></head><body><h2>Welcome</h2><p>We help people.</p><img src="a.jpg"><img src="b.jpg"></body></html>`;

test("weights add up to exactly 100", () => assert.equal(NP_TOTAL, 100));

test("a well-prepared nonprofit homepage scores strong, with every item found", () => {
  const r = scoreNonprofitSite({ url: "https://hopekitchen.org/", html: GOOD });
  assert.ok(r.score >= 90, "score " + r.score);
  assert.equal(r.rating, "Strong");
  assert.equal(r.items.filter((i) => i.status === "missing").length, 0, r.items.filter((i) => i.status === "missing").map((i) => i.key).join(","));
});

test("a bare homepage scores not ready, and explains each gap", () => {
  const r = scoreNonprofitSite({ url: "http://example.org/", html: BAD });
  assert.ok(r.score < 25, "score " + r.score);
  assert.equal(r.rating, "Not ready yet");
  assert.ok(r.missing.length >= 15);
  assert.ok(r.items.every((i) => i.label && i.why && i.areaLabel));
  assert.ok(r.items.find((i) => i.key === "https").status === "missing", "http is not secure");
  assert.ok(r.items.find((i) => i.key === "alt").status === "missing");
  assert.ok(r.missing[0].weight >= r.missing[r.missing.length - 1].weight, "biggest gaps first");
});

test("a Gmail address alone is not an organization email, and nothing is invented", () => {
  const r = scoreNonprofitSite({ url: "https://x.org", html: '<a href="mailto:me@gmail.com">me</a> 123 Main Street (407) 555-0100' });
  assert.equal(r.items.find((i) => i.key === "contact").status, "partial");
  assert.equal(r.items.find((i) => i.key === "ein").status, "missing");
});

test("English, Spanish and Portuguese give the same items with their own words", () => {
  const en = scoreNonprofitSite({ url: "https://x.org", html: BAD }, "en"), es = scoreNonprofitSite({ url: "https://x.org", html: BAD }, "es"), pt = scoreNonprofitSite({ url: "https://x.org", html: BAD }, "pt");
  assert.deepEqual(es.items.map((i) => i.key), en.items.map((i) => i.key)); assert.deepEqual(pt.items.map((i) => i.key), en.items.map((i) => i.key));
  assert.equal(es.score, en.score); assert.equal(pt.score, en.score);
  assert.notEqual(es.items[0].label, en.items[0].label); assert.notEqual(pt.items[0].why, en.items[0].why);
  assert.equal(ratingFor(90, "es"), "Solido"); for (const l of ["en", "es", "pt"]) assert.ok(NP_NOTE[l].length > 100);
});

test("it never fetches private or internal addresses", async () => {
  for (const ip of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "172.16.0.1", "169.254.169.254", "::1", "fd00::1"]) assert.ok(isPrivateIp(ip), ip);
  assert.ok(!isPrivateIp("93.184.216.34"));
  for (const bad of ["http://localhost/", "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data", "ftp://example.org", "http://example.org:8080/", "http://intranet/", "http://foo.internal/"]) await assert.rejects(assertPublicUrl(bad, async () => [{ address: "93.184.216.34" }]), bad);
  await assert.rejects(assertPublicUrl("https://sneaky.example.org/", async () => [{ address: "10.0.0.9" }]), "a public name that points at a private address");
  await assert.doesNotReject(assertPublicUrl("https://example.org/", async () => [{ address: "93.184.216.34" }]));
});

test("redirects are re-checked on every hop and loops stop", async () => {
  let checked = [];
  const assert2 = async (u) => { checked.push(u); if (/evil/.test(u)) throw new Error("blocked"); return new URL(u); };
  const redirect = (to) => ({ status: 302, ok: false, headers: new Map([["location", to]]), text: async () => "" });
  await assert.rejects(fetchSiteHtml("https://a.org", { assert: assert2, fetch: async () => redirect("http://evil.internal/") }), /blocked/);
  assert.ok(checked.length === 2, "the redirect target was checked");
  await assert.rejects(fetchSiteHtml("https://a.org", { assert: assert2, fetch: async (u) => redirect("https://a.org/again") }), /circle/);
  const ok = await fetchSiteHtml("a.org", { assert: assert2, fetch: async () => ({ status: 200, ok: true, headers: new Map(), text: async () => "<h1>hi</h1>" }) });
  assert.equal(ok.html, "<h1>hi</h1>");
});

test("the page has the check card, and the server tells Dispatch, WorkPilot and Tania only when they ask for help", () => {
  const page = fs.readFileSync(new URL("../../../diy-starter/grace.html", import.meta.url), "utf8");
  assert.match(page, /Check if your nonprofit website is compliant and ready/); assert.match(page, /action: 'np_check'/); assert.match(page, /action: 'np_assist'/);
  const src = fs.readFileSync(new URL("../../functions/grace-builder.mjs", import.meta.url), "utf8");
  const check = src.slice(src.indexOf('b.action === "np_check"'), src.indexOf('b.action === "np_assist"'));
  assert.doesNotMatch(check, /addMessages|queueForWorkPilot|emailTania/, "a free check alone notifies nobody");
  const assist = src.slice(src.indexOf('b.action === "np_assist"'), src.indexOf('b.action === "pay_check"'));
  for (const re of [/addMessages\("dispatch"/, /queueForWorkPilot\(/, /emailTania\(/, /b\.consent === true/]) assert.match(assist, re);
  assert.match(src.slice(src.indexOf("async function queueForWorkPilot"), src.indexOf("export default")), /FREE nonprofit readiness check/);
});
