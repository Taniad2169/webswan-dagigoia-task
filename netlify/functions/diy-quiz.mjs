// DIY Website Quiz (Tania, Dec 28 2026). Public game; the answer key and results are for Tania only.
import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { reply, cors, ALLOWED_ORIGINS, verifyOwner } from "../lib/auth.mjs";
import * as quiz from "../lib/quiz-core.mjs";

const store = () => getStore({ name: "diy-quiz", consistency: "strong" });

async function queueForWorkPilot(person, waiting) {
  const st = getStore({ name: "rosie-leads", consistency: "strong" });
  const idx = ((await st.get("lq-index", { type: "json" })) || []).filter((x) => x.status === "pending" || Date.now() - new Date(x.at).getTime() < 14 * 86400000);
  idx.push({
    id: "qz" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex"), kind: "create", at: new Date().toISOString(),
    status: "pending", by: "diy-quiz", name: person.business || person.name, phone: "", email: person.email,
    comment: "DIY website quiz " + (waiting ? "WAITING LIST (spots were full)" : "player") + ": " + person.name + ", " + person.business + ".",
    dropdown: "call back"
  });
  await st.setJSON("lq-index", idx.slice(-500));
}

export default async (req) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, origin);
  if (!ALLOWED_ORIGINS.includes(origin)) return reply(403, { error: "Not allowed from this page." }, origin);
  let b; try { b = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, origin); }
  const out = (r) => reply(r.error ? 400 : 200, r, origin);
  try {
    if (b.action === "status") return out(await quiz.status(store()));
    if (b.action === "start") {
      if (b.website) return out({ error: "Not allowed." }); // honeypot
      const ip = String(req.headers.get("x-nf-client-connection-ip") || "").trim();
      const r = await quiz.start(store(), b, ip);
      if (r.person) { try { await queueForWorkPilot(r.person, !!r.full); } catch (e) {} delete r.person; }
      return out(r);
    }
    if (b.action === "submit") return out(await quiz.submit(store(), b));
    if (b.action === "set_key" || b.action === "results" || b.action === "make_codes") {
      try { await verifyOwner(req); } catch (e) { return reply(401, { error: "Only Tania can do that." }, origin); }
      if (b.action === "set_key") return out(await quiz.setKey(store(), b.key));
      return out(b.action === "results" ? await quiz.results(store(), Date.now(), b.month) : await quiz.makeCodes(store(), b.month));
    }
    return reply(400, { error: "Unknown action." }, origin);
  } catch (e) { return reply(502, { error: "The game had a problem. Please try again." }, origin); }
};
