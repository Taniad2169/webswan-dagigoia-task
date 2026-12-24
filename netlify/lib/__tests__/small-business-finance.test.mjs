import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../team.mjs";
import { TATIANA_SYSTEM } from "../tatiana-assistant-brain.mjs";
import { GRACE_SYSTEM } from "../grace-brain.mjs";
import {
  BUDGET_KNOWLEDGE, CREDIT_KNOWLEDGE, CLARA_FINANCE_KNOWLEDGE, CLARA_CREDIT_ROLE,
  TATIANA_CREDIT_KNOWLEDGE, TATIANA_CREDIT_ROLE, GRACE_CREDIT_KNOWLEDGE, GRACE_CREDIT_ROLE,
} from "../small-business-finance-knowledge.mjs";

test("Clara carries the budget method, the credit method and her meeting role", () => {
  assert.ok(AGENTS.clara.system.includes(BUDGET_KNOWLEDGE));
  assert.ok(AGENTS.clara.system.includes(CREDIT_KNOWLEDGE));
  assert.ok(AGENTS.clara.system.includes(CLARA_CREDIT_ROLE));
  assert.ok(CLARA_FINANCE_KNOWLEDGE.includes("HOW TO APPLY THIS FOR WEBSWAN"));
  assert.match(CLARA_CREDIT_ROLE, /FIRST ASK, DO NOT ASSUME/);
});

test("Tatiana (team page and her own app) carries the credit method and the application role", () => {
  assert.ok(AGENTS.tatiana.system.includes(TATIANA_CREDIT_KNOWLEDGE));
  assert.ok(TATIANA_SYSTEM.includes(TATIANA_CREDIT_KNOWLEDGE));
  assert.ok(TATIANA_CREDIT_KNOWLEDGE.includes(TATIANA_CREDIT_ROLE));
  assert.match(TATIANA_CREDIT_ROLE, /never submit, sign or pay/i);
  assert.match(TATIANA_CREDIT_ROLE, /Never invent a program/);
});

test("Grace carries the credit method and the visitor-guidance role with search", () => {
  assert.ok(GRACE_SYSTEM.includes(GRACE_CREDIT_KNOWLEDGE));
  assert.ok(GRACE_CREDIT_KNOWLEDGE.includes(GRACE_CREDIT_ROLE));
  assert.match(GRACE_CREDIT_ROLE, /RESEARCH/);
  assert.match(GRACE_CREDIT_ROLE, /NEVER PROMISE APPROVAL/);
});

test("only Clara gets the budget method or WebSwan's own money role", () => {
  for (const t of [GRACE_SYSTEM, TATIANA_SYSTEM, AGENTS.tatiana.system]) {
    assert.ok(!t.includes("HOW TO APPLY THIS FOR WEBSWAN"));
    assert.ok(!t.includes(CLARA_CREDIT_ROLE));
  }
  assert.ok(!GRACE_SYSTEM.includes(TATIANA_CREDIT_ROLE));
  for (const k of ["rachel", "jenna", "monica", "rebecca"]) {
    if (AGENTS[k]) assert.ok(!AGENTS[k].system.includes(CREDIT_KNOWLEDGE), k + " must not carry it");
  }
});

test("no stale tax figures, stock-picking, or invented dollar amounts are baked in", () => {
  for (const t of [BUDGET_KNOWLEDGE, CREDIT_KNOWLEDGE, CLARA_CREDIT_ROLE, TATIANA_CREDIT_ROLE, GRACE_CREDIT_ROLE]) {
    assert.ok(!/137,?700|7\.5 ?percent|\$600\b|15\.3/.test(t), "stale tax figure");
    assert.ok(!/\$\d/.test(t), "no dollar amounts in the shared method text");
    assert.ok(!/22 percent|35 percent|\b70 percent/.test(t), "course example margins must not leak");
  }
  assert.match(BUDGET_KNOWLEDGE, /never recommends a specific investment/);
});

test("credit method never promises approval or collects private numbers", () => {
  assert.match(CREDIT_KNOWLEDGE, /never a promise that anyone will be approved/i);
  assert.match(CREDIT_KNOWLEDGE, /never collect a Social Security number/i);
  assert.match(CREDIT_KNOWLEDGE, /never carry a balance just to build credit/i);
});
