import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { GRACE_SYSTEM, GRACE_NAME, cleanLang, limitText, GRACE_MESSAGE_CAP, GRACE_IP_DAILY_CAP } from "../grace-brain.mjs";
import { gatherData } from "../../functions/grace-builder.mjs";
import { SOURCES, GROUPS } from "../activity-stats.mjs";

test("Grace is her own agent, not Tatiana", () => {
  assert.equal(GRACE_NAME, "Grace");
  assert.match(GRACE_SYSTEM, /You are Grace/);
  assert.match(GRACE_SYSTEM, /not Tatiana or any other WebSwan agent/);
  assert.doesNotMatch(GRACE_SYSTEM, /electrician|Aleksander|phone book/i);
});

test("free chat answers how she can help and promises nothing", () => {
  assert.match(GRACE_SYSTEM, /NEVER promise or imply a result/);
  assert.match(GRACE_SYSTEM, /no one can promise that/);
  assert.match(GRACE_SYSTEM, /Do not write full grant applications/);
});

test("Starter Review is a flat fee with no invented price and no percentage", () => {
  assert.match(GRACE_SYSTEM, /flat fee, never a percentage/);
  assert.match(GRACE_SYSTEM, /never invent a number/);
  assert.doesNotMatch(GRACE_SYSTEM, /\$\d/); // no dollar figure anywhere in her brain until Tania sets one
});

test("speaks English, Spanish and Brazilian Portuguese", () => {
  assert.match(GRACE_SYSTEM, /English, Spanish and Brazilian Portuguese/);
  assert.equal(cleanLang("es-MX"), "es");
  assert.equal(cleanLang("pt-BR"), "pt");
  assert.equal(cleanLang("fr"), "en");
  assert.equal(cleanLang(undefined), "en");
  for (const l of ["en", "es", "pt"]) assert.ok(limitText(l).length > 40);
});

test("covers nonprofit start-up, fundraising, grants, small business grants, loans and cash advances honestly", () => {
  for (const re of [/Form 1023/, /fiscal sponsor/, /never call a gift tax-deductible/i, /SAM\.gov/, /never charges a fee to apply/, /merchant cash advance/i, /stacking/, /not a lender, a broker or a financial advisor/, /KEEPING GRANTS ORGANIZED/, /library of their own best answers/]) assert.match(GRACE_SYSTEM, re);
});

test("cost guards exist", () => { assert.ok(GRACE_MESSAGE_CAP > 5 && GRACE_MESSAGE_CAP <= 100); assert.ok(GRACE_IP_DAILY_CAP >= GRACE_MESSAGE_CAP); });

test("a fetched site is handed over as data; a failed fetch is reported, never faked", async () => {
  const ok = await gatherData("please look at https://example.org/about", { readPage: async () => ({ title: "T", text: "We help kids." }), researchWeb: async () => "" });
  assert.match(ok, /SITE DATA/); assert.match(ok, /We help kids\./);
  const bad = await gatherData("see www.example.org", { readPage: async () => { throw new Error("blocked"); }, researchWeb: async () => "" });
  assert.match(bad, /FETCH FAILED/);
  assert.equal(await gatherData("hello there", { readPage: async () => { throw new Error("no"); }, researchWeb: async () => "x" }), "");
});

test("Grace's page is private: noindex, and not linked from the DIY home page or anywhere else on the site", () => {
  const page = fs.readFileSync(new URL("../../../diy-starter/grace.html", import.meta.url), "utf8");
  assert.match(page, /<meta name="robots" content="noindex, nofollow/);
  assert.doesNotMatch(page, /<link rel="canonical"/);
  for (const f of ["diy-starter/index.html", "team/index.html", "voice-studio/index.html"]) {
    assert.doesNotMatch(fs.readFileSync(new URL("../../../" + f, import.meta.url), "utf8"), /grace\.html/, f + " must not link to Grace's private page");
  }
});

test("Dispatch's visit numbers include Grace", () => {
  assert.ok(SOURCES.grace);
  assert.ok(GROUPS.some(([name, keys]) => name === "Grace" && keys.includes("grace")));
});
