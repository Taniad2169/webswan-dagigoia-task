// Tania, Dec 26 2026: files she attaches as BUTTONS in an email (audit result, video, ad template, document). Stored in Netlify Blobs
// under a long random id; anyone who has the link can open the file (that is what lets the prospect see it). Upload is owner-only (team.mjs).
import { getStore } from "@netlify/blobs";
import { randomBytes } from "node:crypto";

export const MAX_EMAIL_FILE = 4 * 1024 * 1024; // the request body limit leaves about this much room
export const EMAIL_FILE_TYPES = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "video/mp4": "mp4" };
const store = () => getStore({ name: "email-files", consistency: "strong" });

// The type is read from the file's own first bytes, never trusted from the browser, so nothing like a web page can be hosted here.
export function sniffType(buf) {
  const a = (s, e) => buf.subarray(s, e).toString("latin1");
  if (a(0, 5) === "%PDF-") return "application/pdf";
  if (a(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (a(0, 4) === "GIF8") return "image/gif";
  if (a(0, 4) === "RIFF" && a(8, 12) === "WEBP") return "image/webp";
  if (a(4, 8) === "ftyp") return "video/mp4";
  return "";
}

export async function addEmailFile({ name, dataBase64 }) {
  const buf = Buffer.from(String(dataBase64 || "").replace(/^data:[^,]*,/, ""), "base64");
  if (!buf.length) return { ok: false, why: "The file is empty." };
  if (buf.length > MAX_EMAIL_FILE) return { ok: false, why: "That file is over 4 MB. Put it on YouTube or Google Drive and paste the link instead." };
  const type = sniffType(buf);
  if (!type) return { ok: false, why: "Only PDF, PNG, JPG, GIF, WEBP and MP4 files can go in an email button." };
  const id = randomBytes(18).toString("base64url");
  const base = String(name || "file").replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} _-]+/gu, "").trim().slice(0, 80) || "file";
  await store().set(id, buf, { metadata: { type, name: base + "." + EMAIL_FILE_TYPES[type] } });
  return { ok: true, id };
}

export async function getEmailFile(id) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(String(id || ""))) return null;
  const hit = await store().getWithMetadata(id, { type: "arrayBuffer" });
  return hit && hit.metadata && EMAIL_FILE_TYPES[hit.metadata.type] ? { data: hit.data, type: hit.metadata.type, name: hit.metadata.name } : null;
}
