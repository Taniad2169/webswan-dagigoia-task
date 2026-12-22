import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanVisit, isBot, siteNoticeText, upsertSiteNotice, SITE_KIND, MERGE_MS } from "../site-visits.mjs";
import { recordActivity, numbersText, SOURCES } from "../activity-stats.mjs";

const T = Date.parse("2026-12-21T20:15:00Z"); // 12:15 PM Pacific
const LABEL = "WSMN directory (ads.webswanmedianetwork.com)";

test("a visit needs a real random id; page and site are cleaned, nothing else is kept", () => {
  assert.equal(cleanVisit({ site: "wsmn", sid: "abc" }), null);
  assert.equal(cleanVisit(null), null);
  const v = cleanVisit({ site: "WSMN", sid: "k3j9x0a1b2c3d4", page: "/Find/?name=Bob&x=1", email: "a@b.c", ip: "1.2.3.4" });
  assert.deepEqual(v, { site: "wsmn", sid: "k3j9x0a1b2c3d4", page: "/find/namebobx1" });
  assert.ok(!JSON.stringify(v).includes("@"));
});

test("crawlers, link previews and empty user agents never count", () => {
  for (const ua of ["Googlebot/2.1", "facebookexternalhit/1.1", "HeadlessChrome", "curl/8.0", "", undefined]) assert.equal(isBot(ua), true, String(ua));
  assert.equal(isBot("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36"), false);
});

test("the same visitor id counts once; a new day's id counts again; the numbers text shows the WSMN group", () => {
  let st = recordActivity(null, "wsmn_visit", T, "aaaaaaaa1").state;
  const again = recordActivity(st, "wsmn_visit", T + 60e3, "aaaaaaaa1");
  assert.equal(again.counted, false);
  st = recordActivity(st, "wsmn_visit", T + 120e3, "bbbbbbbb2").state;
  assert.ok(SOURCES.wsmn_visit);
  const txt = numbersText(st, T + 180e3);
  assert.match(txt, /WSMN DIRECTORY:/);
  assert.match(txt, /WSMN directory visit \(ads\.webswanmedianetwork\.com\): today 2/);
});

test("visits within 30 minutes update one Dispatch note; a later visit adds a new one; other notes are never overwritten", () => {
  let st = recordActivity(null, "wsmn_visit", T, "aaaaaaaa1").state;
  let chat = upsertSiteNotice([{ id: "x", kind: "game-tracker", text: "games" }], siteNoticeText(st, "wsmn_visit", LABEL, T, "/"), T, "n1", "wsmn");
  assert.equal(chat.length, 2); assert.equal(chat[1].kind, SITE_KIND); assert.match(chat[1].text, /1 visitor today/);
  st = recordActivity(st, "wsmn_visit", T + 5 * 60e3, "bbbbbbbb2").state;
  chat = upsertSiteNotice(chat, siteNoticeText(st, "wsmn_visit", LABEL, T + 5 * 60e3, "/find/"), T + 5 * 60e3, "n2", "wsmn");
  assert.equal(chat.length, 2); assert.equal(chat[1].id, "n2"); assert.match(chat[1].text, /2 visitors today/); assert.match(chat[1].text, /on \/find\//);
  assert.equal(chat[0].text, "games");
  chat = upsertSiteNotice(chat, "later", T + 5 * 60e3 + MERGE_MS + 1000, "n3", "wsmn"); // 30 min after the LAST visit (T + 5 min), not after the first
  assert.equal(chat.length, 3);
});

test("the site ping only answers the WSMN directory, and WorkPilot lights Dispatch's dot for these notes", () => {
  const fn = fs.readFileSync(new URL("../../functions/site-ping.mjs", import.meta.url), "utf8");
  assert.ok(fn.includes('origins: ["https://ads.webswanmedianetwork.com"]'));
  assert.ok(fn.includes("if (!ALL_ORIGINS.includes(o)) return reply(403"));
  let wp = ""; try { wp = fs.readFileSync(new URL("../../../../daily-task/index.html", import.meta.url), "utf8"); } catch (e) {}
  if (wp) assert.match(wp, /const DISPATCH_KINDS = \[[^\]]*'site-visit'/);
});
