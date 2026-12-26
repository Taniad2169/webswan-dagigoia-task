import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { GRACE_SYSTEM, GRACE_NAME, GRACE_STARTER_PRICE, cleanLang, limitText, GRACE_MESSAGE_CAP, GRACE_IP_DAILY_CAP } from "../grace-brain.mjs";
import { gatherData, gracePriceParams, graceLinkParams } from "../../functions/grace-builder.mjs";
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

test("Starter Review is a flat $99, paid first on Stripe, never a percentage, with a firm no-refund rule once the report is delivered", () => {
  assert.equal(GRACE_STARTER_PRICE, 99);
  assert.match(GRACE_SYSTEM, /flat \$99, one time, never a percentage/);
  assert.match(GRACE_SYSTEM, /paid first, by card on a secure Stripe page/);
  assert.match(GRACE_SYSTEM, /no refunds/); assert.match(GRACE_SYSTEM, /never offer or promise a refund/); assert.match(GRACE_SYSTEM, /never claim it is shared with nobody at all/);
  assert.equal((GRACE_SYSTEM.match(/\$\d+/g) || []).filter((x) => !["$99", "$250", "$75", "$999", "$1", "$149"].includes(x)).length, 0, "no other price anywhere in Grace's brain ($250 and $75 are IRS donor-disclosure thresholds; $999-$1,499 + $149/month is the Nonprofit Website package Tania approved Dec 26 2026)");
});

test("the Stripe request is for exactly $99 one time and returns to Grace's page with the lead id", () => {
  const price = gracePriceParams("glabc123456");
  assert.equal(price.unit_amount, "9900"); assert.equal(price.currency, "usd");
  const link = graceLinkParams("glabc123456", "price_x");
  assert.equal(link["line_items[0][quantity]"], "1");
  assert.equal(link["restrictions[completed_sessions][limit]"], "1");
  assert.match(link["after_completion[redirect][url]"], /\/diy-starter\/grace\.html\?paid=glabc123456$/);
  assert.equal(link["metadata[leadId]"], "glabc123456");
});

test("Tania is told only after payment: the lead action never emails or queues, pay_check does", () => {
  const src = fs.readFileSync(new URL("../../functions/grace-builder.mjs", import.meta.url), "utf8");
  const leadPart = src.slice(src.indexOf('b.action === "lead"'), src.indexOf("Free nonprofit readiness check"));
  assert.doesNotMatch(leadPart, /emailTania\(|queueForWorkPilot\(/);
  const checkPart = src.slice(src.indexOf('b.action === "pay_check"'), src.indexOf("default: a chat turn"));
  assert.match(checkPart, /emailTania\(rec\)/); assert.match(checkPart, /queueForWorkPilot\(rec\)/);
  assert.ok(checkPart.indexOf('rec.status = "paid"') < checkPart.indexOf("emailTania(rec)"), "marked paid before notifying so a repeat check cannot notify twice");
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
  for (const f of ["diy-starter/index.html", "voice-studio/index.html"]) {
    assert.doesNotMatch(fs.readFileSync(new URL("../../../" + f, import.meta.url), "utf8"), /grace\.html/, f + " must not link to Grace's page");
  }
  // The signed-in AI Office may link to Tania's OWN owner-only workspace (team/grace.html, Dec 24 2026), never to the public DIY page.
  const office = fs.readFileSync(new URL("../../../team/index.html", import.meta.url), "utf8");
  assert.doesNotMatch(office, /diy-starter\/grace\.html/, "the AI Office must not link to the public Grace page");
});

test("Dispatch's visit numbers include Grace", () => {
  assert.ok(SOURCES.grace);
  assert.ok(GROUPS.some(([name, keys]) => name === "Grace" && keys.includes("grace")));
});

import { UX_AUDIT_KNOWLEDGE } from "../ux-audit-knowledge.mjs";
import { AGENTS } from "../team.mjs";
test("the website audit method is shared by Grace, Sebastien, Sentinel (voice) and Sentinel DIY, without any outside brand, price or statistic", () => {
  for (const re of [/SIX dimensions|six dimensions/i, /4\.5 to 1/, /44 by 44/, /EVIDENCE FIRST/, /Never invent a score/, /ACROSS PAGES/]) assert.match(UX_AUDIT_KNOWLEDGE, re);
  assert.doesNotMatch(UX_AUDIT_KNOWLEDGE, /UXAudit|Nielsen|Baymard|Mixpanel|\$\d/i);
  assert.ok(GRACE_SYSTEM.includes("HOW TO AUDIT A WEBSITE"));
  assert.ok(AGENTS.sebastien.system.includes("HOW TO AUDIT A WEBSITE"));
  assert.ok(AGENTS.sentinel.system.includes("HOW TO AUDIT A WEBSITE"));
  assert.ok(AGENTS.dispatch.system.includes("HOW TO AUDIT A WEBSITE"));
  // receptionists must stay lean (a bloated prompt hurt Jennifer): the audit method is NOT added to phone agents
  for (const k of ["rachel", "jenna"]) if (AGENTS[k]) assert.ok(!AGENTS[k].system.includes("HOW TO AUDIT A WEBSITE"), k);
  const sb = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.match(sb, /\$\{UX_AUDIT_KNOWLEDGE\}/);
});

test("the form makes them agree, shows the no-refund notice, and only a Continue click creates the payment", () => {
  const page = fs.readFileSync(new URL("../../../diy-starter/grace.html", import.meta.url), "utf8");
  for (const re of [/no refunds/, /do not sell your information|does not sell my information/, /Continue submission/, /Please tick the agree box/]) assert.match(page, re);
  const submit = page.slice(page.indexOf("addEventListener('submit'"), page.indexOf("rv_back').addEventListener"));
  assert.doesNotMatch(submit, /post\(/, "submitting the form alone must not call the server");
  assert.match(submit, /f_consent'\)\.checked/);
  const cont = page.slice(page.indexOf("rv_go').addEventListener"), page.indexOf("// Back from Stripe"));
  assert.match(cont, /action: 'lead'/); assert.match(cont, /refundAck: true/);
  const src = fs.readFileSync(new URL("../../functions/grace-builder.mjs", import.meta.url), "utf8");
  assert.match(src, /b\.refundAck !== true/);
  assert.match(src, /b\.consent === true/);
});

test("Grace's public chat blocks copying and printing and carries the swan watermark", () => {
  const html = fs.readFileSync(new URL("../../../diy-starter/grace.html", import.meta.url), "utf8");
  assert.match(html, /id="gwm"/);
  assert.match(html, /ws-watermark-tile\.png/);
  assert.match(html, /'copy', 'cut', 'contextmenu'/);
  assert.match(html, /@media print \{ #logwrap \{ display:none/);
  assert.match(html, /user-select:none/);
});
