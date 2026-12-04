// Track 2 -- genuine, backend-verified per-agent identity for WorkPilot's new dedicated fields.
// Tania, Dec 3 2026: "Do not trust a caller-supplied agent name as proof of identity." This file is the fix.
//
// Why this exists: WorkPilot's existing WP_CODES passcode check (daily-task/index.html) runs ENTIRELY in the
// browser -- it hashes what you type and compares it to a list baked into the page's own JS, with no server
// round-trip at all. It decides what the UI *shows*; it has never decided what the backend *allows*. Every
// WorkPilot write today reaches Firestore through one single shared sign-in, so nothing server-side has ever
// known which human was actually typing. This file adds a real, separate, server-verified identity so the new
// gated endpoint (Deck 4) can trust *who* is asking, not just believe whatever agent name a request claims.
//
// Design, kept deliberately close to the existing codebase's own conventions rather than inventing new ones:
//   - Passcode hashing reuses WorkPilot's own existing scheme exactly (SHA-256 of the trimmed, uppercased
//     passcode) -- so an agent's existing passcode (or a new one chosen the same way) works here too; nothing
//     new for Tania to invent per agent beyond picking a passcode, same as she already does for Eva/Jenna.
//   - The session token is the same three-part, base64url, header.payload.signature shape as the Firebase ID
//     tokens lib/auth.mjs already verifies -- familiar shape, just HMAC-SHA256 (symmetric) instead of RS256,
//     because these are internal agents with shared passcodes, not individual Google-authenticated people.
//   - Short-lived (default 12h, one working day) so a leaked token has a small, bounded blast radius; an agent
//     re-authenticates (re-enters their passcode) to get a new one, same as logging back into WorkPilot today.
//
// What this file deliberately does NOT do yet (named here, not hidden): it does not eliminate the single shared
// Firestore identity underneath WorkPilot's EXISTING 4 note boxes -- that remains Deck-4-plus, later-phase work,
// per the CEO's own correction tonight. This only guards the NEW gated endpoint for the 5 dedicated fields.
//
// CEO's operating vision, Dec 4: "complete the authentication security review. Verify individual credentials,
// login rate limiting, token expiration, revocation, secure storage, and backend authorization." Added this
// pass (token expiration and secure storage already existed above): per-agent login rate limiting (a small
// in-memory-of-Blobs failure counter, not a new service) and per-agent token revocation (an epoch counter --
// bumping it instantly invalidates every token issued before the bump, without needing a list of individual
// tokens to track and clean up). Both read/write the same small "agent-auth-security" Blobs store. Still named
// here as unresolved, exactly as the CEO asked: the legacy single shared Firestore identity underneath
// WorkPilot's original 4 note boxes.

import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

function securityStore() { return getStore({ name: "agent-auth-security", consistency: "strong" }); }

// ---- Who exists, and what they're allowed to touch -------------------------------------------------------
// Internal ids match the rest of the codebase exactly (e.g. Jonathan is "linda" everywhere else -- see
// jonathan-after-call.mjs, queueSebastienAction's by="linda" -- kept identical here on purpose so a lookup by
// agent id never has to translate between two different naming schemes).
export const AGENT_IDS = ["ceo", "mariska", "sebastien", "eva", "rachel", "linda", "jenna", "george"];

// Field-level permissions for the 5 new dedicated fields (Deck 4). "ceo" always has every permission; listed
// explicitly anyway so the table is the single readable source of truth, not an implicit exception.
export const DEDICATED_FIELDS = [
  "sebastienProspectIntelligence", // Sebastien's investigation profile
  "evaEmailContent",               // Email content prepared for Eva
  "rachelFollowupScript",          // Follow-up script for Rachel
  "jonathanComplianceBriefing",    // Compliance briefing for Jonathan (incl. Sentinel's technical report)
  "jonathanConsultationResults"    // Jonathan's consultation results
];

// read = may fetch the field's current value; write = may replace/append it. Mariska is monitoring/coordination
// only (read, never write, per the CEO's responsibility matrix) until a real coordination action is defined.
const PERMISSIONS = {
  ceo:       { read: DEDICATED_FIELDS, write: DEDICATED_FIELDS },
  mariska:   { read: DEDICATED_FIELDS, write: [] },
  sebastien: { read: ["sebastienProspectIntelligence", "evaEmailContent", "rachelFollowupScript", "jonathanComplianceBriefing"], write: ["sebastienProspectIntelligence", "evaEmailContent", "rachelFollowupScript", "jonathanComplianceBriefing"] },
  eva:       { read: ["evaEmailContent"], write: ["evaEmailContent"] },
  rachel:    { read: ["rachelFollowupScript"], write: ["rachelFollowupScript"] },
  linda:     { read: ["jonathanComplianceBriefing", "jonathanConsultationResults"], write: ["jonathanComplianceBriefing", "jonathanConsultationResults"] }, // Jonathan
  jenna:     { read: [], write: [] }, // existing 4 boxes only -- untouched, out of this gate entirely
  george:    { read: [], write: [] }  // same as Jenna
};

export function agentCan(agent, field, mode) {
  const perm = PERMISSIONS[agent];
  if (!perm) return false;
  return perm[mode === "write" ? "write" : "read"].includes(field);
}

// ---- Passcode hashing (identical to daily-task/index.html's wpHash, so existing passcodes keep working) --
export function hashPasscode(raw) {
  return crypto.createHash("sha256").update(String(raw == null ? "" : raw).trim().toUpperCase()).digest("hex");
}

// ---- Credential store -------------------------------------------------------------------------------------
// Netlify env var AGENT_PASSCODE_HASHES: a JSON object { "<agentId>": "<sha256 hex of their passcode>", ... }.
// Deliberately NOT bundled with a default/fallback value -- a missing or malformed env var fails loudly rather
// than silently accepting any passcode, which would be worse than not having this at all.
function loadCredentials() {
  const raw = process.env.AGENT_PASSCODE_HASHES;
  if (!raw) throw new Error("AGENT_PASSCODE_HASHES is not configured -- agent login is unavailable until it is set.");
  let parsed;
  try { parsed = JSON.parse(raw); } catch (e) { throw new Error("AGENT_PASSCODE_HASHES is not valid JSON."); }
  if (!parsed || typeof parsed !== "object") throw new Error("AGENT_PASSCODE_HASHES must be a JSON object of agentId -> passcode hash.");
  return parsed;
}

// ---- Session tokens: header.payload.signature, base64url, HMAC-SHA256 -------------------------------------
const b64url = (buf) => Buffer.from(buf).toString("base64url");
const b64urlJson = (obj) => b64url(JSON.stringify(obj));
const fromB64urlJson = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

function signingSecret() {
  const s = process.env.AGENT_AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AGENT_AUTH_SECRET is not configured (or too short) -- agent sessions cannot be issued or verified.");
  return s;
}

const DEFAULT_TTL_SECONDS = 12 * 3600; // one working day

export async function issueAgentToken(agent, ttlSeconds) {
  if (!AGENT_IDS.includes(agent)) throw new Error("Unknown agent id: " + agent);
  const secret = signingSecret();
  const now = Math.floor(Date.now() / 1000);
  const epoch = await currentEpoch(agent);
  const header = { alg: "HS256", typ: "AGT" };
  const payload = { agent, epoch, iat: now, exp: now + Math.max(300, Math.min(86400, Number(ttlSeconds) || DEFAULT_TTL_SECONDS)) };
  const signingInput = b64urlJson(header) + "." + b64urlJson(payload);
  const sig = crypto.createHmac("sha256", secret).update(signingInput).digest("base64url");
  return { token: signingInput + "." + sig, exp: payload.exp };
}

// Verifies signature + expiry + that the agent id is one we know about. Returns the VERIFIED agent id -- this
// is the only place a caller's identity should ever come from in the new gated endpoint; never trust a
// request body's own "agent" field, which is exactly the hole the CEO flagged.
export async function verifyAgentToken(token) {
  const secret = signingSecret();
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed session token.");
  const [h, p, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", secret).update(h + "." + p).digest("base64url");
  const a = Buffer.from(sig); const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new Error("Invalid session token signature.");
  let header, payload;
  try { header = fromB64urlJson(h); payload = fromB64urlJson(p); } catch (e) { throw new Error("Malformed session token contents."); }
  if (header.alg !== "HS256" || header.typ !== "AGT") throw new Error("Unsupported token type.");
  const now = Math.floor(Date.now() / 1000);
  if (!(payload.exp > now)) throw new Error("Session token expired -- please log in again.");
  if (!AGENT_IDS.includes(payload.agent)) throw new Error("Session token names an unknown agent.");
  // Revocation: a token's embedded epoch (0 if it predates this feature) must match or exceed the agent's
  // CURRENT epoch. revokeAgentSessions() bumps the current epoch, which instantly makes every token issued
  // before that bump fail here, with no list of individual tokens to track or clean up.
  const nowEpoch = await currentEpoch(payload.agent);
  if ((payload.epoch || 0) < nowEpoch) throw new Error("Session token was revoked -- please log in again.");
  return payload.agent;
}

// ---- Revocation: a per-agent epoch counter in Blobs. Bumping it instantly invalidates every token issued
// for that agent before the bump (verifyAgentToken checks a token's embedded epoch against this). Read
// failures degrade to epoch 0 (i.e. "nothing revoked") rather than blocking every login/verification during a
// transient Blobs hiccup -- a security CHECK should never itself become a new way to lock everyone out.
async function currentEpoch(agent) {
  try { const v = await securityStore().get("epoch:" + agent); return Number(v) || 0; } catch (e) { return 0; }
}
export async function revokeAgentSessions(agent) {
  if (!AGENT_IDS.includes(agent)) throw new Error("Unknown agent id: " + agent);
  const next = (await currentEpoch(agent)) + 1;
  await securityStore().set("epoch:" + agent, String(next));
  return { agent, epoch: next };
}

// ---- Login rate limiting: a sliding window of failed attempts per agent id, same degrade-gracefully
// philosophy as revocation above -- a Blobs read/write failure here fails OPEN (login proceeds on the
// passcode check alone) rather than locking out every agent whenever Blobs has a transient problem.
const MAX_ATTEMPTS = Number(process.env.AGENT_LOGIN_MAX_ATTEMPTS) || 5;
const WINDOW_MS = (Number(process.env.AGENT_LOGIN_WINDOW_MINUTES) || 15) * 60e3;
const LOCKOUT_MS = (Number(process.env.AGENT_LOGIN_LOCKOUT_MINUTES) || 15) * 60e3;
// Read-only: is this agent currently locked out from a prior burst of failures? Never records anything --
// callers check this FIRST, before touching the passcode at all, then separately report the outcome below.
async function loginLockout(agent) {
  let rec;
  try { rec = (await securityStore().get("attempts:" + agent, { type: "json" })) || null; } catch (e) { return { blocked: false }; }
  const now = Date.now();
  if (rec && rec.lockedUntil && rec.lockedUntil > now) return { blocked: true, retryAfterSeconds: Math.ceil((rec.lockedUntil - now) / 1000) };
  return { blocked: false };
}
// Records the actual outcome of a passcode check. A success clears the counter entirely; a failure increments
// it within a sliding window and locks the agent out once MAX_ATTEMPTS is reached within WINDOW_MS.
async function recordLoginResult(agent, succeeded) {
  if (succeeded) { try { await securityStore().delete("attempts:" + agent); } catch (e) {} return; }
  let rec;
  try { rec = (await securityStore().get("attempts:" + agent, { type: "json" })) || null; } catch (e) { return; }
  const now = Date.now();
  const withinWindow = rec && rec.firstAt && now - rec.firstAt < WINDOW_MS;
  const count = (withinWindow ? rec.count : 0) + 1;
  const firstAt = withinWindow ? rec.firstAt : now;
  const next = { count, firstAt, lockedUntil: count >= MAX_ATTEMPTS ? now + LOCKOUT_MS : 0 };
  try { await securityStore().setJSON("attempts:" + agent, next); } catch (e) {}
}

// ---- Login: passcode in, short-lived session token out -----------------------------------------------------
export async function agentLogin(agentClaim, passcode) {
  const agent = String(agentClaim || "").toLowerCase().trim();
  if (!AGENT_IDS.includes(agent)) return { error: "Unknown agent." };
  const gate = await loginLockout(agent);
  if (gate.blocked) return { error: "Too many failed login attempts for " + agent + ". Try again in about " + Math.ceil(gate.retryAfterSeconds / 60) + " minute(s)." };
  const creds = loadCredentials();
  const stored = creds[agent];
  if (!stored) return { error: "No passcode is configured for " + agent + " yet." };
  const got = hashPasscode(passcode);
  const a = Buffer.from(got, "hex"); const b = Buffer.from(String(stored), "hex");
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  await recordLoginResult(agent, ok);
  if (!ok) return { error: "Incorrect passcode." };
  const { token, exp } = await issueAgentToken(agent);
  return { agent, token, exp };
}

// ---- Request-level helper for the new gated endpoint ---------------------------------------------------------
// Pulls the bearer token off the request, verifies it, and returns the VERIFIED agent id. Deliberately takes no
// "claimed agent" parameter at all -- there is nothing here for a caller to spoof.
export async function verifiedAgentFromRequest(req) {
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("Missing agent session token.");
  return await verifyAgentToken(token);
}
