import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { linkifyCitations, P3_DOCTOR, P3_FIRM, p3For, extractUrls, verifyLinks, buildComplianceBody } from "../compliance-templates.mjs";
import { assembleLavenderEmail } from "../rachel-pipeline.mjs";

test("paragraph 3 says Rebecca calls to set the appointment; Sebastien's brain carries the same words", () => {
  const brain = fs.readFileSync(new URL("../team.mjs", import.meta.url), "utf8");
  assert.ok(brain.includes(P3_DOCTOR.split(". Rebecca")[0].slice(0, 60)));
  assert.match(P3_DOCTOR, /Rebecca will be calling to set the appointment with the doctor or the person in charge of compliance/);
  assert.match(P3_FIRM, /attorney or the person in charge of compliance/);
  assert.equal(p3For({ business: "Smith Dental" }), P3_DOCTOR);
  assert.equal(p3For({ business: "Garrett Law Offices" }), P3_FIRM);
  assert.ok(!/Jonathan|Rachel/.test(P3_DOCTOR + P3_FIRM));
});
test("email = paragraph 1 (law + links) + paragraph 2 (Sebastien's findings) + paragraph 3, in order", () => {
  const r = assembleLavenderEmail({ kind: "compliance", business: "Lee Dental", links: [] }, { subject: "S", findings: "SEB P2" }, "LAW P1 [src](https://x.example.com)");
  const a = r.body.indexOf("LAW P1"), b = r.body.indexOf("SEB P2"), c = r.body.indexOf("We will go over the findings");
  assert.ok(a === 0 && b > a && c > b);
});
test("meta text is never used as paragraph 2", () => {
  const r = assembleLavenderEmail({ kind: "compliance", business: "X" }, { subject: "S", findings: "No specific finding was provided to me, so I can't name one without inventing it." }, "P1");
  assert.ok(!r.body.includes("provided to me"));
});
test("link check: every source link must answer or the paragraph is not used", async () => {
  assert.deepEqual(extractUrls("see [a](https://a.gov/x) and https://b.com/y."), ["https://a.gov/x", "https://b.com/y"]);
  const ok = await verifyLinks("[a](https://a.gov/x)", async () => ({ status: 200 }));
  assert.equal(ok.ok, true);
  const dead = await verifyLinks("[a](https://a.gov/x)", async () => ({ status: 404 }));
  assert.equal(dead.ok, false);
  const none = await verifyLinks("no links here", async () => ({ status: 200 }));
  assert.equal(none.ok, false);
  const err = await verifyLinks("https://a.gov/x", async () => { throw new Error("boom"); });
  assert.equal(err.ok, false);
});
test("the queue refuses to draft without paragraph 1 links or paragraph 2", () => {
  const src = fs.readFileSync(new URL("../team-jobs.mjs", import.meta.url), "utf8");
  assert.match(src, /could not prepare paragraph 1 with verified source links/);
  assert.match(src, /Sebastien could not write paragraph 2/);
  assert.equal(buildComplianceBody({ business: "X" }, "", "").body.includes("\n\n\n"), false);
});
test("Perplexity citations: [n] markers become real links and the Sources list is cut", () => {
  const raw = "California requires access [1] and fines apply [2]. Lawsuits are common [3].\n\nSources:\n- ADA.gov (https://www.ada.gov/web) \n- CA Civil Code (https://leginfo.legislature.ca.gov/x)";
  const out = linkifyCitations(raw);
  assert.ok(out.includes("[ADA.gov](https://www.ada.gov/web)") && out.includes("[CA Civil Code](https://leginfo.legislature.ca.gov/x)"));
  assert.ok(!/Sources:|\[3\]|\[1\]/.test(out), out);
});
test("Perplexity with no inline markers: top sources are attached as real links", () => {
  const out = linkifyCitations("Georgia requires accessible sites and fines apply.\n\nSources:\n- ADA.gov (https://www.ada.gov/web)\n- Justia (https://law.justia.com/x)");
  assert.ok(out.includes("[ADA.gov](https://www.ada.gov/web)") && !/Sources:/.test(out), out);
});
