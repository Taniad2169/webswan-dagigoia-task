import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildRunwayRequest, readRunwayTask, runwayEstimate, RUNWAY_VERSION } from "../runway.mjs";

const IMG = "data:image/jpeg;base64," + "A".repeat(200);
test("photo -> gen4_turbo image_to_video with the photo, shape and length", () => {
  const r = buildRunwayRequest({ mode: "image", prompt: "she smiles and waves", shape: "portrait", secs: 10, imageDataUri: IMG });
  assert.equal(r.path, "/v1/image_to_video");
  assert.deepEqual({ ...r.body, promptImage: "x" }, { model: "gen4_turbo", promptText: "she smiles and waves", ratio: "720:1280", duration: 10, promptImage: "x" });
  assert.equal(r.estimate, 0.5);
});
test("words -> seedance2_5 text_to_video, 80-credit minimum, no square", () => {
  const r = buildRunwayRequest({ mode: "text", prompt: "a lighthouse at dusk", shape: "square", secs: 5 });
  assert.equal(r.path, "/v1/text_to_video"); assert.equal(r.body.ratio, "1280:720"); assert.equal(r.body.promptImage, undefined);
  assert.equal(r.estimate, 1.5); assert.equal(runwayEstimate("text", 2), 0.8);
});
test("refuses a missing photo or description", () => {
  assert.throws(() => buildRunwayRequest({ mode: "image", prompt: "move", shape: "square", secs: 5 }), /Add the photo/);
  assert.throws(() => buildRunwayRequest({ mode: "text", prompt: " ", secs: 5 }), /Describe/);
  assert.throws(() => buildRunwayRequest({ mode: "x", prompt: "a" }), /Pick/);
});
test("task answers: working, done with the first output, failed with the reason", () => {
  assert.equal(readRunwayTask({ status: "RUNNING" }).state, "working");
  assert.deepEqual(readRunwayTask({ status: "SUCCEEDED", output: ["https://x/v.mp4"] }), { state: "done", url: "https://x/v.mp4" });
  assert.equal(readRunwayTask({ status: "FAILED", failure: "moderation" }).error, "moderation");
});
test("the function is owner-only, capped daily, and does nothing without the key", () => {
  const f = readFileSync(new URL("../../functions/runway-video.mjs", import.meta.url), "utf8");
  assert.match(f, /verifyAnyOwner/); assert.match(f, /RUNWAY_DAILY/); assert.match(f, /RUNWAYML_API_SECRET/); assert.match(f, /X-Runway-Version/);
  assert.equal(RUNWAY_VERSION, "2024-11-06"); assert.ok(!/schedule/.test(f), "no scheduled run");
});
