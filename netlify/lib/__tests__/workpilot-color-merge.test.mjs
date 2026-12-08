import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const P = "/home/claude/daily-task/index.html";
test("WorkPilot color merge: a later stage (lavender) is never overwritten by an older local color", { skip: !fs.existsSync(P) }, () => {
  const src = fs.readFileSync(P, "utf8");
  const a = src.indexOf("const TM_STAGE_RANK"), b = src.indexOf("function mergeDailyTaskData");
  assert.ok(a > 0 && b > a);
  const mergeTmColorMaps = new Function(src.slice(a, b) + "; return mergeTmColorMaps;")();
  assert.equal(mergeTmColorMaps({ x: "green" }, { x: "lavender" }).x, "lavender", "stale local green must not beat cloud lavender");
  assert.equal(mergeTmColorMaps({ x: "lavender" }, { x: "green" }).x, "lavender");
  assert.equal(mergeTmColorMaps({ x: "lavender" }, { x: "lightgrey" }).x, "lightgrey", "later stage wins");
  assert.equal(mergeTmColorMaps({ x: "yellow" }, { x: "blue" }).x, "yellow", "otherwise this device still wins");
  assert.deepEqual(mergeTmColorMaps({ a: "green" }, { b: "lavender" }), { a: "green", b: "lavender" }, "both devices' entries kept");
  assert.match(src, /mergeTmColorMaps\(a, b\) : Object\.assign/);
});
