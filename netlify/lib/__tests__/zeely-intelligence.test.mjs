import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ZEELY_AD_BRIEF, ZEELY_VIDEO_BRIEF, ZEELY_DIY_BRIEF } from "../zeely-ad-intelligence.mjs";

const team = fs.readFileSync(new URL("../team.mjs", import.meta.url), "utf8");
const lip = fs.readFileSync(new URL("../../functions/lipsync.mjs", import.meta.url), "utf8");
const sb = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");

test("Zeely method is attached to Kobe, Sentinel (team), Gips, the Video Maker and Sentinel DIY", () => {
  for (const k of ["gips", "sdr", "sentinel"]) assert.ok(team.includes(`AGENTS.${k}.system += ZEELY_AD_BRIEF;`), k);
  assert.ok(lip.includes("${ZEELY_VIDEO_BRIEF}"));
  assert.ok(sb.includes("${ZEELY_DIY_BRIEF}"));
});

test("it is method only: never named to prospects, no claims we own it, healthcare/legal review, no prices", () => {
  assert.match(ZEELY_AD_BRIEF, /never recommend or name the product, never claim WebSwan has it/);
  assert.match(ZEELY_AD_BRIEF, /healthcare and legal[\s\S]*need a human to review/);
  assert.match(ZEELY_AD_BRIEF, /never quote a price/i);
  assert.match(ZEELY_VIDEO_BRIEF, /never name any tool/);
  assert.match(ZEELY_DIY_BRIEF, /never name any tool to the visitor/);
  assert.doesNotMatch(ZEELY_VIDEO_BRIEF + ZEELY_DIY_BRIEF, /zeely/i);
  assert.doesNotMatch(ZEELY_DIY_BRIEF, /\$\d/);
});
