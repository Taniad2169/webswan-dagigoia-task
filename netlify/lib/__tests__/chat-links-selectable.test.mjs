import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

let html = ""; try { html = fs.readFileSync(new URL("../../../../daily-task/index.html", import.meta.url), "utf8"); } catch (e) { /* Pages repo not checked out beside this one */ }
const maybe = html ? test : test.skip;
const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function loadRich() {
  const i = html.indexOf("window.wpRichText = function"), r = html.indexOf("return t;", i), j = html.indexOf("};", r) + 2;
  const w = {}; new Function("window", html.slice(i, j))(w); return w.wpRichText;
}

maybe("Dispatch and Mariska replies: links are real links, **bold** is bold, nothing else can run", () => {
  const rich = loadRich();
  const out = rich(esc("**Business Audit:**\nhttps://taniad2169.github.io/Business-Audit/\nSee [Compliance Audit](https://taniad2169.github.io/Daily-task/webswan-audit-command-center.html) <script>x</script> javascript:alert(1) [x](javascript:alert(2))"));
  assert.match(out, /<b>Business Audit:<\/b>/);
  assert.match(out, /<a href="https:\/\/taniad2169\.github\.io\/Business-Audit\/" target="_blank" rel="noopener noreferrer"/);
  assert.match(out, />Compliance Audit<\/a>/);
  assert.ok(!out.includes("<script>"));
  assert.ok(!/href="javascript/i.test(out));
});

maybe("the chat bubbles are selectable (the page is select-none) and use the link maker for his replies only", () => {
  assert.equal(html.split("data-selectable>' + (mine ? dispatchEsc(text) : window.wpRichText(dispatchEsc(text)))").length - 1, 1);
  assert.equal(html.split("data-selectable>' + (mine ? mariskaEsc(text) : window.wpRichText(mariskaEsc(text)))").length - 1, 1);
  assert.match(html, /input,textarea,select,\[contenteditable\],\[data-selectable\]\{-webkit-user-select:text;user-select:text\}/);
});
