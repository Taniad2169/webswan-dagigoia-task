// Shared Firestore (webswan-marketing) helpers for WorkPilot backend code -- extracted Dec 3 2026 (Track 2) from
// ai-calls-workpilot.mjs so the same, already-proven service-account auth isn't re-invented or copy-pasted into
// every new WorkPilot-touching function. Pure extraction: the JWT-signing/OAuth-exchange logic itself is
// byte-for-byte what ai-calls-workpilot.mjs already used in production, just made importable.
//
// Auth note (same as it always was): this signs a short-lived JWT with the workpilot-sync GCP service account's
// private key and exchanges it for a Google OAuth2 access token scoped to Firestore. This goes through Google
// Cloud IAM, not Firestore Security Rules, so it can read AND update existing docs -- not just create them.
import crypto from "node:crypto";

export const PROJECT = process.env.WORKPILOT_FIREBASE_PROJECT || "webswan-marketing";
const FIRESTORE_BASE = (p) => `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${p}`;

let cachedToken = null, cachedExp = 0;
export async function serviceAccountToken() {
  if (cachedToken && Date.now() < cachedExp - 60000) return cachedToken;
  const email = process.env.WORKPILOT_SYNC_CLIENT_EMAIL;
  const pkey = String(process.env.WORKPILOT_SYNC_PRIVATE_KEY || "").replace(/\\n/g, "\n");
  if (!email || !pkey) throw new Error("WORKPILOT_SYNC_CLIENT_EMAIL / WORKPILOT_SYNC_PRIVATE_KEY is not set on webswan-billing in Netlify");
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = b64({ alg: "RS256", typ: "JWT" }) + "." + b64({ iss: email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 });
  const signature = crypto.createSign("RSA-SHA256").update(unsigned).sign(pkey).toString("base64url");
  const jwt = unsigned + "." + signature;
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + encodeURIComponent(jwt) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error("WorkPilot sync auth failed: " + ((d.error_description || d.error) || r.status));
  cachedToken = d.access_token; cachedExp = now * 1000 + (d.expires_in || 3600) * 1000;
  return cachedToken;
}

// ---- Small helpers for the Firestore REST document shape, shared by any new gated endpoint -----------------
export function toFirestoreFields(obj, cap = 3000) {
  const fields = {};
  for (const [k, v] of Object.entries(obj || {})) if (v !== "" && v != null) fields[k] = { stringValue: String(v).slice(0, cap) };
  return fields;
}
export function fromFirestoreFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = (v && (v.stringValue ?? v.integerValue ?? v.booleanValue)) ?? "";
  return out;
}

export async function getDoc(path) {
  const token = await serviceAccountToken();
  const r = await fetch(FIRESTORE_BASE(path), { headers: { authorization: "Bearer " + token } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Firestore read failed (" + r.status + ") for " + path);
  const doc = await r.json();
  return { fields: fromFirestoreFields(doc.fields), raw: doc };
}

// Non-destructive append for a single named field: reads what's there, stamps the new text on top with a
// PT timestamp + the writing agent's display name, and keeps everything that was there before underneath --
// same principle as WorkPilot's existing "stampNote" button (never silently overwrites). Shared by the gated
// dedicated-fields endpoint and the Jonathan<->Sentinel integration so both write fields the exact same way.
export async function appendDedicatedField(docPath, field, text, agentLabel, cap = 8000) {
  const doc = await getDoc(docPath);
  if (!doc) return null; // caller decides what "no such doc" means (404, skip, etc.)
  const existing = doc.fields[field] || "";
  const stamp = "[" + new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " PT \u00b7 " + agentLabel + "]";
  const newValue = (stamp + "\n" + text + (existing ? "\n\n" + existing : "")).slice(0, cap);
  await patchDocFields(docPath, { [field]: newValue }, cap);
  return newValue;
}

// Field-masked update -- only the named fields are touched, exactly like ai-calls-workpilot.mjs's existing
// write, so this can never clobber a field it wasn't explicitly asked to write.
export async function patchDocFields(path, fieldsObj, cap = 3000) {
  const token = await serviceAccountToken();
  const fields = toFirestoreFields(fieldsObj, cap);
  const mask = Object.keys(fields).map((k) => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");
  const r = await fetch(FIRESTORE_BASE(path) + (mask ? "?" + mask : ""), { method: "PATCH", headers: { "content-type": "application/json", authorization: "Bearer " + token }, body: JSON.stringify({ fields }) });
  if (!r.ok && r.status !== 409) throw new Error("Firestore write failed (" + r.status + ") for " + path + ": " + (await r.text().catch(() => "")).slice(0, 300));
  return true;
}
