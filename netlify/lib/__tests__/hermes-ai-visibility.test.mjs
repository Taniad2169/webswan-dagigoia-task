// Tania, Dec 29 2026: Hermes Agent trained into Eva, Sebastien, Sentinel, Sentinel DIY, Claudie Boo, Mariska and Dispatch; AI Visibility lens for Sebastien.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { AGENTS } from "../team.mjs";
import { HERMES_CORE, HERMES_FOR_EVA, HERMES_FOR_SEBASTIEN, HERMES_FOR_SENTINEL, HERMES_FOR_SENTINEL_DIY, HERMES_FOR_CLAUDE, HERMES_FOR_MARISKA, HERMES_FOR_DISPATCH } from "../hermes-agent-knowledge.mjs";
import { AI_VISIBILITY_FOR_SEBASTIEN } from "../ai-visibility-knowledge.mjs";

const count = (hay, needle) => hay.split(needle).length - 1;
const CORE_MARK = "HERMES AGENT (hermesagent.com";

test("Hermes is in exactly the six AI Office brains Tania named, once each", () => {
  const pairs = { eva: "(Eva)", sebastien: "(Sebastien, profiling)", sentinel: "(Sentinel, the AI Office chat and voice)", claude: "(Claudie Boo, CTO)", mariska: "(Mariska)", dispatch: "(Dispatch, leads and outreach)" };
  for (const [k, mark] of Object.entries(pairs)) {
    assert.equal(count(AGENTS[k].system, CORE_MARK), 1, k + " has the core once");
    assert.ok(AGENTS[k].system.includes("HOW YOU USE THE HERMES AGENT STUDY " + mark), k + " has its own slice");
  }
});

test("Hermes stays out of every other brain, including all live calling agents", () => {
  for (const k of Object.keys(AGENTS)) {
    if (["eva", "sebastien", "sentinel", "claude", "mariska", "dispatch"].includes(k)) continue;
    assert.equal(count(AGENTS[k].system, CORE_MARK), 0, k);
  }
});

test("Sentinel DIY (customer-facing) gets a short, safe slice wired into its prompt exactly once", () => {
  const src = fs.readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.equal(count(src, "HERMES_FOR_SENTINEL_DIY"), 2); // one import, one use
  assert.ok(src.includes("${ZEELY_DIY_BRIEF}${HERMES_FOR_SENTINEL_DIY}${SENTINEL_DIY_SEARCH}`;"));
  assert.ok(HERMES_FOR_SENTINEL_DIY.length < 1000, "kept short: " + HERMES_FOR_SENTINEL_DIY.length);
  assert.match(HERMES_FOR_SENTINEL_DIY, /do not say WebSwan uses or resells it/);
  assert.doesNotMatch(HERMES_FOR_SENTINEL_DIY, /\$\d/); // no prices to a visitor
});

test("the Hermes text is honest: not installed, not resold, approval before anything leaves, no addresses", () => {
  assert.match(HERMES_CORE, /has not installed it, does not resell it/);
  assert.match(HERMES_CORE, /approval before anything leaves the building/);
  assert.match(HERMES_CORE, /MIT licence/);
  for (const t of [HERMES_CORE, HERMES_FOR_EVA, HERMES_FOR_SEBASTIEN, HERMES_FOR_SENTINEL, HERMES_FOR_SENTINEL_DIY, HERMES_FOR_CLAUDE, HERMES_FOR_MARISKA, HERMES_FOR_DISPATCH]) {
    assert.doesNotMatch(t, /@[a-z0-9-]+\.(com|org|net|io)/i);
  }
  assert.match(HERMES_FOR_DISPATCH, /complimentary \(never "free"\)/);
  assert.match(HERMES_FOR_CLAUDE, /ONE push goes out per session/);
});

test("Sebastien carries the AI Visibility lens once, with five areas and only approved prices", () => {
  assert.equal(count(AGENTS.sebastien.system, "AI VISIBILITY LENS"), 1);
  for (const k of ["eva", "dispatch", "claude", "mariska", "monica", "george", "rebecca", "rachel", "jenna"]) if (AGENTS[k]) assert.equal(count(AGENTS[k].system, "AI VISIBILITY LENS"), 0, k);
  for (let i = 1; i <= 5; i++) assert.ok(AI_VISIBILITY_FOR_SEBASTIEN.includes("\n" + i + ". "), "area " + i);
  assert.match(AI_VISIBILITY_FOR_SEBASTIEN, /NOT a scan/);
  assert.match(AI_VISIBILITY_FOR_SEBASTIEN, /\$698 to build, \$149 a month/);
  assert.match(AI_VISIBILITY_FOR_SEBASTIEN, /\$49 Found, \$69 Found \+ Leads/);
  assert.match(AI_VISIBILITY_FOR_SEBASTIEN, /\$399 add-on for members, \$499 standalone full service, \$299 standalone appointment setting/);
  assert.match(AI_VISIBILITY_FOR_SEBASTIEN, /say "complimentary", never "free"/);
  const prices = [...AI_VISIBILITY_FOR_SEBASTIEN.matchAll(/\$\d[\d,]*/g)].map((m) => m[0]);
  for (const p of prices) assert.ok(["$698", "$149", "$399", "$499", "$299", "$49", "$69"].includes(p), "unexpected price " + p);
});
