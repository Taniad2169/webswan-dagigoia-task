import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
// Dec 8 2026: a typo in the Voice Studio page's main script (the Jenna offer menu) broke the whole page and sign-in looped. Every inline script
// on the pages Netlify serves must at least parse, so that can never ship again.
for (const rel of ["../../../voice-studio/index.html"]) {
  test("every inline script in " + rel.split("/").pop() + " (voice-studio) parses", () => {
    const html = fs.readFileSync(new URL(rel, import.meta.url), "utf8");
    const re = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g; let m, n = 0;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-syntax-"));
    while ((m = re.exec(html))) {
      n++; const isModule = /type\s*=\s*["']module["']/.test(m[1]);
      const f = path.join(dir, "s" + n + (isModule ? ".mjs" : ".cjs")); fs.writeFileSync(f, m[2]);
      const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
      assert.equal(r.status, 0, "inline script #" + n + " has a syntax error: " + String(r.stderr).split("\n").slice(0, 4).join(" | "));
    }
    assert.ok(n >= 3);
  });
}
test("the Jenna offer menu is built by calling select(), not by text inside quotes", () => {
  const html = fs.readFileSync(new URL("../../../voice-studio/index.html", import.meta.url), "utf8");
  assert.ok(html.includes("'<div>' + select('What is Jenna calling about?"));
  assert.ok(!html.includes("'<div>${select("));
});
