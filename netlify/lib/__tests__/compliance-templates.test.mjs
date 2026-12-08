import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { linkifyCitations, extractUrls, verifyLinks } from "../compliance-templates.mjs";
import { assembleLavenderEmail } from "../rachel-pipeline.mjs";

test("no fixed templates: Sebastien's brain tells him to write all 3 paragraphs himself, with Rebecca", () => {
  const brain = fs.readFileSync(new URL("../team.mjs", import.meta.url), "utf8");
  assert.match(brain, /NO TEMPLATES/);
  assert.match(brain, /Rebecca will be calling/);
  assert.ok(!/PARAGRAPH 3 -- fixed/.test(brain));
});
test("email = paragraph 1 (law + links) + paragraph 2 (Sebastien's findings) + paragraph 3, in order", () => {
  const r = assembleLavenderEmail({ kind: "compliance", business: "Lee Dental", links: [] }, { subject: "S", findings: "SEB P2", solution: "SEB P3 Rebecca will call." }, "LAW P1 [src](https://x.example.com)");
  const a = r.body.indexOf("LAW P1"), b = r.body.indexOf("SEB P2"), c = r.body.indexOf("SEB P3");
  assert.ok(a === 0 && b > a && c > b);
});
test("meta text is never used as paragraph 2", () => {
  const r = assembleLavenderEmail({ kind: "compliance", business: "X" }, { subject: "S", findings: "No specific finding was provided to me, so I can't name one without inventing it.", solution: "S3" }, "P1");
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
test("the queue refuses to draft without paragraph 1, 2 or 3", () => {
  const src = fs.readFileSync(new URL("../team-jobs.mjs", import.meta.url), "utf8");
  assert.match(src, /Sebastien could not write paragraph 1/);
  assert.match(src, /Sebastien could not write paragraph 2/);
  assert.match(src, /Sebastien could not write paragraph 3/);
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

import { mdLinksToHtml, mdLinksToText, dropSentencesWithUrls } from "../compliance-templates.mjs";
test("markdown links become real anchors / plain 'text (url)'", () => {
  assert.equal(mdLinksToHtml("see [ADA](https://www.ada.gov/web) now"), 'see <a href="https://www.ada.gov/web">ADA</a> now');
  assert.equal(mdLinksToText("see [ADA](https://www.ada.gov/web) now"), "see ADA (https://www.ada.gov/web) now");
});
test("sentences citing a dead link are dropped, live ones kept", () => {
  const t = "Fines reach $250,000 [a](https://dead.example/x). The ADA applies [b](https://www.ada.gov/web).";
  const r = dropSentencesWithUrls(t, ["https://dead.example/x (404)"]);
  assert.ok(!r.includes("dead.example") && r.includes("ada.gov"));
});
