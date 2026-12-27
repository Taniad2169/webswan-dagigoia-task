import test from "node:test";
import assert from "node:assert/strict";
import { sniffType, addEmailFile, getEmailFile, MAX_EMAIL_FILE } from "../email-files.mjs";

test("email buttons only host real PDFs, pictures and mp4s, judged by their bytes", () => {
  assert.equal(sniffType(Buffer.from("%PDF-1.7 x")), "application/pdf");
  assert.equal(sniffType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffType(Buffer.from("<!doctype html><script>")), "");
});

test("too big, wrong type and bad ids are refused before storage is touched", async () => {
  assert.equal((await addEmailFile({ name: "a.html", dataBase64: Buffer.from("<html>").toString("base64") })).ok, false);
  assert.equal((await addEmailFile({ name: "big.pdf", dataBase64: Buffer.alloc(MAX_EMAIL_FILE + 1).toString("base64") })).ok, false);
  assert.equal(await getEmailFile("../secret"), null);
});
