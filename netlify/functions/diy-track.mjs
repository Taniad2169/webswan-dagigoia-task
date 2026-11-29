// Tania, Nov 28: lightweight visit/engagement counters for the diy-starter page, so she can see in
// a backoffice dashboard how many people visited, and how many tried the landing-page build, the
// Website Analysis, or the ADA/cookie compliance check. Public, no auth (same trust level as the
// compliance-check/sentinel-builder functions it sits beside) -- it only ever increments a counter,
// never reads or writes anything else. The frontend dedupes per browser session so a reload or a
// few clicks back and forth don't inflate the numbers.
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS } from "../lib/auth.mjs";

const store = () => getStore({ name: "diy-analytics", consistency: "strong" });
const KIND = new Set(["visit", "landingPage", "analysis", "compliance"]);
const KEY = "counts";

export default async (req, context) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  let body; try { body = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }

  const kind = String(body.kind || "");
  if (!KIND.has(kind)) return reply(400, { error: "Unknown kind." }, origin);

  const st = store();
  try {
    const cur = (await st.get(KEY, { type: "json" })) || { visit: 0, landingPage: 0, analysis: 0, compliance: 0, since: new Date().toISOString() };
    cur[kind] = (cur[kind] || 0) + 1;
    cur.updatedAt = new Date().toISOString();
    await st.setJSON(KEY, cur);
  } catch (e) { /* best-effort -- never block the visitor over an analytics hiccup */ }

  return reply(200, { ok: true }, origin);
};
