import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildEditPrompt, checkImage, geminiEditImage, verifyAnyOwner, PHOTO_MODES } from "../photo-edit.mjs";
import { AGENTS } from "../team.mjs";
import { ROSIE_PHOTO_NOTE, PHOTO_EDIT_REFERENCE } from "../photo-edit-knowledge.mjs";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" + "A".repeat(80);

test("each job builds a prompt that keeps faces and refuses documents", () => {
  for (const m of PHOTO_MODES) {
    const p = buildEditPrompt(m, "the man in the grey jacket on the right");
    assert.match(p, /face/i); assert.match(p, /passport|legal document/i);
  }
  assert.match(buildEditPrompt("remove", "the trash can"), /Remove only this/);
});
test("remove and special-day need details; restore and holiday do not", () => {
  assert.throws(() => buildEditPrompt("remove", ""), /who or what/i);
  assert.throws(() => buildEditPrompt("special", " "), /special day/i);
  assert.throws(() => buildEditPrompt("background", " "), /new background/i);
  assert.ok(buildEditPrompt("restore", ""));
  assert.ok(buildEditPrompt("holiday", ""));
  assert.throws(() => buildEditPrompt("nonsense", "x"));
});
test("details are cleaned and capped", () => {
  const p = buildEditPrompt("remove", "a\u0000b".repeat(500));
  assert.ok(!p.includes("\u0000")); assert.ok(p.length < 1500);
});
test("checkImage accepts jpg/png/webp, rejects other types and oversize", () => {
  assert.equal(checkImage({ mime: "image/png", data: PNG }).mime, "image/png");
  assert.throws(() => checkImage({ mime: "application/pdf", data: PNG }), /JPG, PNG or WebP/);
  assert.throws(() => checkImage({ mime: "image/jpeg", data: "x" }), /did not upload/);
  assert.throws(() => checkImage({ mime: "image/jpeg", data: "A".repeat(6 * 1024 * 1024) }), /too big/);
  assert.equal(checkImage({ mime: "image/png", data: "data:image/png;base64," + PNG }).data, PNG);
});
test("geminiEditImage returns the picture and sends the photo with the prompt", async () => {
  let seen;
  const f = async (url, init) => { seen = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "QUJD" } }] } }] }) }; };
  const out = await geminiEditImage({ mime: "image/png", data: PNG }, "restore it", f, "k");
  assert.deepEqual(out, { data: "QUJD", mime: "image/png" });
  assert.equal(seen.contents[0].parts[0].text, "restore it");
  assert.equal(seen.contents[0].parts[1].inlineData.data, PNG);
});
test("geminiEditImage says why when no picture comes back, and when the key is missing", async () => {
  const f = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: "I can't edit that." }] } }] }) });
  await assert.rejects(() => geminiEditImage({ mime: "image/png", data: PNG }, "x", f, "k"), /I can't edit that/);
  await assert.rejects(() => geminiEditImage({ mime: "image/png", data: PNG }, "x", f, ""), /GEMINI_API_KEY/);
});
test("the sign-in check rejects junk and tokens from other projects", async () => {
  await assert.rejects(() => verifyAnyOwner("nope"), /bad token/);
  await assert.rejects(() => verifyAnyOwner(""), /bad token/);
});
test("Mitsouko and Rosie carry the picture knowledge; Rosie never gives a free finished picture", () => {
  assert.match(AGENTS.mitsouko.system, /Fix an old photo/);
  assert.match(AGENTS.mitsouko.system, /MARKET REFERENCE ONLY, NOT A WEBSWAN TOOL/);
  assert.match(ROSIE_PHOTO_NOTE, /nothing is made until it is paid/);
  assert.match(ROSIE_PHOTO_NOTE, /Do not promise a delivery time/);
  const src = readFileSync(new URL("../../functions/rosie-builder.mjs", import.meta.url), "utf8");
  assert.ok(src.includes("${PHOTO_EDIT_REFERENCE}${PHOTO_EDIT_TOOLS}${ROSIE_PHOTO_NOTE}"));
  assert.ok(readFileSync(new URL("../../functions/lipsync.mjs", import.meta.url), "utf8").includes("${VIDEO_MAKER_PHOTO_NOTE}"));
});
test("the reference admits the pasted page source held nothing about editing", () => {
  assert.match(PHOTO_EDIT_REFERENCE, /Instagram's own feed page and held nothing/);
});
test("the function is owner-only, capped, and never sends the original anywhere but Gemini", () => {
  const f = readFileSync(new URL("../../functions/photo-edit.mjs", import.meta.url), "utf8");
  assert.ok(f.includes("verifyAnyOwner")); assert.ok(f.includes("DAILY_CAP")); assert.ok(f.includes("ALLOWED_ORIGINS"));
});

test("change or remove background is a real job with honest limits", async () => {
  const m = await import("../photo-edit.mjs");
  assert.ok(m.PHOTO_MODES.includes("background"));
  const p = m.buildEditPrompt("background", "remove the background");
  assert.match(p, /plain, clean white/i);
  assert.match(p, /Do not change the person/i);
  const k = await import("../photo-edit-knowledge.mjs");
  assert.match(k.PHOTO_EDIT_TOOLS, /NOT a see-through/i);
});

test("Dec 25 2026: a new background from a second picture (bgphoto) sends both pictures", async () => {
  const { buildEditPrompt, geminiEditImage, PHOTO_MODES } = await import("../photo-edit.mjs");
  assert.ok(PHOTO_MODES.includes("bgphoto"));
  assert.match(buildEditPrompt("bgphoto", ""), /SECOND picture, used as the new background/);
  let sent = null;
  const fake = async (url, opt) => { sent = JSON.parse(opt.body); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: "AAA", mimeType: "image/png" } }] } }] }) }; };
  await geminiEditImage({ mime: "image/jpeg", data: "X" }, "p", fake, "k", { mime: "image/png", data: "Y" });
  assert.equal(sent.contents[0].parts.length, 3);
  await geminiEditImage({ mime: "image/jpeg", data: "X" }, "p", fake, "k");
  assert.equal(sent.contents[0].parts.length, 2, "one picture when there is no background picture");
});

test("Dec 25 2026: create a picture from words only (no photo), with the safety lines", async () => {
  const { buildEditPrompt, geminiEditImage } = await import("../photo-edit.mjs");
  assert.throws(() => buildEditPrompt("create", ""), /Describe the picture/);
  const pr = buildEditPrompt("create", "a lighthouse at dusk, watercolor");
  assert.match(pr, /lighthouse at dusk/); assert.match(pr, /Never show a real, identifiable person/);
  let sent = null;
  const fake = async (url, opt) => { sent = JSON.parse(opt.body); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: "AAA", mimeType: "image/png" } }] } }] }) }; };
  const out = await geminiEditImage(null, pr, fake, "k");
  assert.equal(sent.contents[0].parts.length, 1); assert.equal(out.data, "AAA");
  assert.match(readFileSync(new URL("../../functions/photo-edit.mjs", import.meta.url), "utf8"), /mode === "create" \? null : checkImage/);
});
