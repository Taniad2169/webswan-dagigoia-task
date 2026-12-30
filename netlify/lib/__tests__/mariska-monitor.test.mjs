import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARISKA_MONITOR } from "../mariska-monitor-knowledge.mjs";
import { AGENTS } from "../team.mjs";

const fn = readFileSync(new URL("../../functions/team.mjs", import.meta.url), "utf8");

test("Mariska's brain carries the monitor block exactly once", () => {
  const n = AGENTS.mariska.system.split("CALL MONITOR").length - 1;
  assert.equal(n, 1);
  assert.ok(AGENTS.mariska.system.includes(MARISKA_MONITOR));
});

test("monitor block covers the agents, the stages, and the notify rule", () => {
  for (const w of ["Rachel", "Jenna", "George", "Rebecca", "Jonathan", "Sebastien", "Monica"]) assert.ok(MARISKA_MONITOR.includes(w), w);
  for (const st of ["hot", "followup", "paylink", "interested", "won", "paid", "new", "found", "lost", "declined"]) assert.ok(MARISKA_MONITOR.includes(st), st);
  assert.match(MARISKA_MONITOR, /MOREAU/);
  assert.doesNotMatch(MARISKA_MONITOR, /MORENO/);
  assert.match(MARISKA_MONITOR, /\(\(CRM:/);
});

test("honest about George, Jennifer and background scanning; no 'free' wording", () => {
  assert.match(MARISKA_MONITOR, /email/i);
  assert.match(MARISKA_MONITOR, /scheduled job/i);
  assert.doesNotMatch(MARISKA_MONITOR, /free trial|for free/i);
});

test("brain block is small and balanced", () => {
  assert.ok(MARISKA_MONITOR.length < 8000, String(MARISKA_MONITOR.length));
  assert.equal((MARISKA_MONITOR.match(/\(\(/g) || []).length, (MARISKA_MONITOR.match(/\)\)/g) || []).length);
});

test("team function loads real call transcripts for Mariska", () => {
  assert.match(fn, /RECENT REAL CALLS BY AGENT/);
  assert.match(fn, /callTranscripts\(/);
});
