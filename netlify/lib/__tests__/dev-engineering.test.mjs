import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEV_ENGINEERING_KNOWLEDGE, DEV_ENGINEERING_DIY } from "../dev-engineering-knowledge.mjs";
import { AGENTS } from "../team.mjs";

test("Claudie Boo and Sentinel both carry the developer standard", () => {
  for (const a of ["claude", "sentinel"]) {
    assert.ok(AGENTS[a].system.includes("PROFESSIONAL DEVELOPER STANDARD"), a);
    assert.ok(AGENTS[a].system.includes("AI SOFTWARE ARCHITECTURE"), a);
  }
});

test("the developer standard covers debugging html, saas, and ai architecture", () => {
  for (const t of ["DEBUGGING HTML", "TENANCY", "idempotent", "prompt injection", "no dead air", "Never say something is fixed, tested or live unless it actually was"])
    assert.ok(DEV_ENGINEERING_KNOWLEDGE.includes(t), t);
});

test("DevStudioAI is a market reference, two companies kept apart, never a WebSwan tool", () => {
  assert.match(DEV_ENGINEERING_KNOWLEDGE, /MARKET REFERENCE ONLY, NOT A WEBSWAN TOOL/);
  assert.match(DEV_ENGINEERING_KNOWLEDGE, /DEVSTUDIO\.AI by TATA ELXSI/);
  assert.match(DEV_ENGINEERING_KNOWLEDGE, /Never say WebSwan resells it/);
  assert.match(DEV_ENGINEERING_KNOWLEDGE, /vendor's marketing claims -- not checked by WebSwan/);
});

test("Claudie Boo's own rule is untouched: he applies lasting changes, Tania approves", () => {
  assert.match(DEV_ENGINEERING_KNOWLEDGE, /Tania approves them/);
});

test("Sentinel DIY gets the short, internal-only version wired into the builder prompt", () => {
  assert.match(DEV_ENGINEERING_DIY, /never volunteer it/);
  assert.ok(!/devstudioai/i.test(DEV_ENGINEERING_DIY), "no competitor name for visitors");
  const src = readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.ok(src.includes("${DEV_ENGINEERING_DIY}"));
});

test("Voice Studio has a DevStudio button that opens devstudioai.cloud in a new tab", () => {
  const h = readFileSync(new URL("../../../voice-studio/index.html", import.meta.url), "utf8");
  assert.match(h, /<a href="https:\/\/devstudioai\.cloud\/" target="_blank" rel="noopener noreferrer"[^>]*>🛠️ DevStudio<\/a>/);
  assert.equal((h.match(/devstudioai\.cloud/g) || []).length, 1);
});

import { NONPROFIT_SITE_AUDIT, NONPROFIT_AUDIT_ASK } from "../nonprofit-site-knowledge.mjs";
import { TATIANA_SYSTEM } from "../tatiana-assistant-brain.mjs";
import { GRACE_SYSTEM } from "../grace-brain.mjs";

test("the nonprofit-website audit is shared: Grace, Claudie Boo, Sentinel and Dispatch (not Tatiana, not Sentinel DIY)", () => {
  for (const a of ["claude", "sentinel", "dispatch"]) {
    assert.ok(AGENTS[a].system.includes("A READY, COMPLIANT NONPROFIT WEBSITE"), a);
    assert.ok(AGENTS[a].system.includes("HOW TANIA ASKS FOR A NONPROFIT WEBSITE AUDIT"), a);
  }
  assert.ok(!TATIANA_SYSTEM.includes("HOW TANIA ASKS FOR A NONPROFIT WEBSITE AUDIT"), "Tania meant Grace, not Tatiana");
  assert.ok(!AGENTS.tatiana.system.includes("HOW TANIA ASKS FOR A NONPROFIT WEBSITE AUDIT"));
  assert.ok(GRACE_SYSTEM.includes("A READY, COMPLIANT NONPROFIT WEBSITE"));
  assert.ok(GRACE_SYSTEM.includes("THE FREE READINESS CHECK"));
  const src = readFileSync(new URL("../../functions/sentinel-builder.mjs", import.meta.url), "utf8");
  assert.ok(!src.includes("${NONPROFIT_SITE_AUDIT}"), "Tania, Dec 26 2026: no audits or compliance talk in Sentinel DIY");
});

test("the nonprofit audit stays honest: no invented numbers, not legal advice, says what it could not see", () => {
  assert.match(NONPROFIT_AUDIT_ASK, /COULD NOT SEE/);
  assert.match(NONPROFIT_AUDIT_ASK, /not legal advice/);
  assert.match(NONPROFIT_AUDIT_ASK, /Never invent an EIN/);
  assert.match(NONPROFIT_SITE_AUDIT, /nonprofit attorney must confirm/);
  assert.ok(!NONPROFIT_SITE_AUDIT.includes("THE FREE READINESS CHECK"), "Grace's page button text stays Grace-only");
});
