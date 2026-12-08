import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { P1, P3, pickComplianceTemplate, buildComplianceBody } from "../compliance-templates.mjs";
import { assembleLavenderEmail } from "../rachel-pipeline.mjs";

test("fixed paragraphs stay word for word identical to Sebastien's brain", () => {
  const brain = fs.readFileSync(new URL("../team.mjs", import.meta.url), "utf8");
  for (const k of ["A", "B", "C"]) assert.ok(brain.includes(P1[k]), "template " + k + " paragraph 1 drifted from team.mjs");
  assert.ok(brain.includes(P3), "paragraph 3 drifted from team.mjs");
});
test("template pick: A by default, C when something present is broken, B only when explicitly confirmed", () => {
  assert.equal(pickComplianceTemplate({ note: "no accessibility tool, no banner" }), "A");
  assert.equal(pickComplianceTemplate({ note: "cookie banner has no reject-all option" }), "C");
  assert.equal(pickComplianceTemplate({ note: "accessibility widget is broken" }), "C");
  assert.equal(pickComplianceTemplate({ note: "has a cookie banner, no accessibility tool" }), "B_ADA");
  assert.equal(pickComplianceTemplate({ note: "has an accessibility widget but no cookie banner" }), "B_COOKIE");
  assert.equal(pickComplianceTemplate({ note: "no cookie banner and no accessibility tool" }), "A");
  assert.equal(pickComplianceTemplate({ note: "no banner", state: "TX" }), "A", "never guess a state has no cookie law");
});
test("assembled compliance email = fixed P1 + Jonathan's paragraph 2 + fixed P3 (+ links), in that order", () => {
  const r = assembleLavenderEmail({ kind: "compliance", name: "Dr Lee", business: "Lee Dental", note: "no banner", links: [{ label: "", url: "https://x.example.com" }] }, { subject: "S", findings: "SEB FINDINGS" }, "JONATHAN P2");
  const i1 = r.body.indexOf(P1.A.slice(0, 40)), i2 = r.body.indexOf("JONATHAN P2"), i3 = r.body.indexOf(P3.slice(0, 40)), il = r.body.indexOf("https://x.example.com");
  assert.ok(i1 === 0 && i2 > i1 && i3 > i2 && il > i3);
  assert.ok(!r.body.includes("SEB FINDINGS"), "Sebastien's findings are only the fallback when Jonathan wrote nothing");
  assert.equal(r.subject, "S");
});
test("falls back to Sebastien's findings for paragraph 2 only when Jonathan's is empty", () => {
  const r = assembleLavenderEmail({ kind: "compliance", business: "X", note: "" }, { subject: "S", findings: "SEB FINDINGS" }, "");
  assert.ok(r.body.includes("SEB FINDINGS"));
});
test("the queue refuses to email a template with no paragraph 2", () => {
  assert.match(fs.readFileSync(new URL("../team-jobs.mjs", import.meta.url), "utf8"), /Sebastien could not write paragraph 2/);
  assert.equal(buildComplianceBody({ note: "" }, "").body.includes("\n\n\n"), false);
});
