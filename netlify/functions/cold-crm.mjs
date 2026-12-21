// Owner-only list behind WorkPilot's "Cold email CRM" screen (Tania, Dec 21 2026). Not scheduled: it runs only when she opens the screen.
//   list    -> the logged cold emails, newest first; first checks Gmail's Sent mail so drafts she has since sent show as "sent"
//   update  -> edit name / company / phone / website / comment (500 chars) on one row
//   pushed  -> mark rows as pushed to WorkPilot (so they show "In WorkPilot" and are not pushed twice by accident)
//   hide    -> take rows off the list (nothing else is touched; the email in Gmail is not deleted)
import { verifyOwner, reply, cors } from "../lib/auth.mjs";
import { defaultCrmStore, crmUpdate, crmMarkPushed, crmHide, crmRefreshSent, publicRow } from "../lib/cold-crm.mjs";
import { scriptCall } from "../lib/team-jobs.mjs";

export default async (req) => {
  const o = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(o) });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" }, o);
  try { await verifyOwner(req); } catch (e) { return reply(401, { error: "Sign in as the owner first." }, o); }
  let b; try { b = await req.json(); } catch (e) { return reply(400, { error: "Bad request." }, o); }
  const store = defaultCrmStore;
  try {
    if (b.action === "list") {
      let rows = await store.get(), note = "";
      if (!b.skipGmail) {
        const r = await crmRefreshSent(rows, scriptCall);
        note = r.error;
        if (r.changed) { rows = r.rows; await store.set(rows); }
      }
      return reply(200, { ok: true, rows: rows.map(publicRow), note }, o);
    }
    if (b.action === "update") {
      const rows = await store.get(), r = crmUpdate(rows, String(b.id || ""), b.fields);
      if (!r.hit) return reply(404, { error: "That row is not on the list any more." }, o);
      await store.set(r.rows);
      return reply(200, { ok: true, row: publicRow(r.rows.find((x) => x.id === b.id)) }, o);
    }
    if (b.action === "pushed") {
      const ids = Array.isArray(b.ids) ? b.ids.slice(0, 100).map(String) : [];
      const r = crmMarkPushed(await store.get(), ids);
      if (r.n) await store.set(r.rows);
      return reply(200, { ok: true, marked: r.n }, o);
    }
    if (b.action === "hide") {
      const ids = Array.isArray(b.ids) ? b.ids.slice(0, 100).map(String) : [];
      const rows = await store.get(), left = crmHide(rows, ids);
      if (left.length !== rows.length) await store.set(left);
      return reply(200, { ok: true, removed: rows.length - left.length }, o);
    }
    return reply(400, { error: "Unknown action." }, o);
  } catch (e) {
    return reply(500, { error: "The list could not be read: " + String(e.message || e).slice(0, 120) }, o);
  }
};
