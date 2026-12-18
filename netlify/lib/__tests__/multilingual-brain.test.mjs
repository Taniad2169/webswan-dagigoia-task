import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { AGENTS } from "../team.mjs";

test("Eva, Rachel and Mariska carry the multilingual brain exactly once", () => {
  for (const k of ["eva", "rachel", "mariska"]) {
    const t = AGENTS[k].system;
    assert.equal((t.match(/MULTILINGUAL -- READ, WRITE AND SPEAK/g) || []).length, 1, k + " has it once");
    assert.ok(t.includes("Haitian Creole"), k + " knows Haitian Creole");
    assert.ok(t.includes("do not fake it"), k + " never fakes a language it cannot voice");
  }
});

test("other agents are untouched by the multilingual brain", () => {
  for (const k of ["jenna", "rebecca", "sebastien", "dispatch", "george"]) {
    assert.ok(!AGENTS[k].system.includes("MULTILINGUAL -- READ, WRITE AND SPEAK"), k + " must not get it");
  }
});

test("Rosie's prompt has the language paragraph once", () => {
  const src = fs.readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.equal((src.match(/LANGUAGES \(Tania, Dec 18 2026\)/g) || []).length, 1);
  assert.ok(src.includes("Haitian Creole (Kreyol ayisyen"));
});

test("Eva never adds a signature block to her drafts (Tania, Dec 18 2026)", () => {
  const actions = fs.readFileSync(new URL("../agent-actions.mjs", import.meta.url), "utf8");
  const team = fs.readFileSync(new URL("../team.mjs", import.meta.url), "utf8");
  assert.match(actions, /NO SIGNATURE \(Tania, Dec 18 2026, firm\)/);
  assert.match(team, /NEVER add a signature block \(Tania, Dec 18 2026\)/);
});
