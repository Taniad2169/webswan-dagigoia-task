import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

// Dec 17 2026: one stray backtick in team/index.html (the new Copy button) was a SyntaxError that stopped that page's whole
// main script -- the Google sign-in worked, but the page never reacted to it, so the lock screen just came back (a "login loop").
// Nothing caught it because the page is plain HTML, not a module the other tests import. Every inline <script> on the pages
// Tania signs in to must at least parse.
for (const page of ["team/index.html", "voice-studio/index.html", "diy-starter/index.html"]) {
  test(page + ": every inline <script> block parses", () => {
    const html = fs.readFileSync(new URL("../../../" + page, import.meta.url), "utf8");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "parse-"));
    let n = 0;
    for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      const attrs = m[1], body = m[2];
      if (/\bsrc=/.test(attrs) || !body.trim() || /type="(?!module)[^"]*"/.test(attrs)) continue; // external, empty, or JSON/other types
      const f = path.join(dir, "s" + (n++) + (/type="module"/.test(attrs) ? ".mjs" : ".js"));
      fs.writeFileSync(f, body);
      const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
      assert.equal(r.status, 0, page + " script #" + n + " does not parse:\n" + String(r.stderr).split("\n").slice(0, 6).join("\n"));
    }
    assert.ok(n > 0, "found no inline scripts in " + page);
  });
}
