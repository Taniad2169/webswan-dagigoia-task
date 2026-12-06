import test from "node:test";
import assert from "node:assert/strict";

// Tania, Dec 6 2026, her exact bug report: "the lavendar was not changing the light grey boo check on that
// too." Root cause (confirmed by direct inspection, see team-jobs.mjs's evaQueue() comment): the earlier fix
// called setWorkflowStatus(it.id, "light-gray", ...), which writes a Firestore field daily-task/index.html
// never reads. The real, visible color mechanism is this same comment-tag queue Jonathan's hot/jonscheduled
// flags already use (queueSebastienAction -> pollSebastienQueue() in index.html -> setTmColor()). This test
// covers the one thing most likely to silently break that fix again: the tag allow-list in team.mjs's
// queueSebastienAction downgrading an unrecognized tag to "note" without any error, which would make a lead
// quietly get a wrong note instead of turning grey, exactly as happened before this fix. It does not cover
// pollSebastienQueue()'s own browser-side setTmColor() call (no DOM/localStorage harness in this suite) --
// that part was verified by direct code reading and a plain `node --check` syntax pass, not a running test.
test("queueSebastienAction: the lightgrey tag is accepted as-is, not silently downgraded to a plain note", async (t) => {
  const stores = new Map();
  const fakeStore = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const data = stores.get(name);
    return {
      get: async (key, opts) => {
        const v = data.get(key);
        if (v === undefined) return opts && opts.type === "json" ? null : undefined;
        return opts && opts.type === "json" ? JSON.parse(v) : v;
      },
      set: async (key, v) => { data.set(key, v); },
      setJSON: async (key, v) => { data.set(key, JSON.stringify(v)); },
      delete: async (key) => { data.delete(key); },
    };
  };
  t.mock.module("@netlify/blobs", { namedExports: { getStore: ({ name }) => fakeStore(name) } });

  const { queueSebastienAction, teamStore } = await import("../team.mjs");
  // Seed a WorkPilot snapshot with one lead, exactly as lavenderQueue()'s real pkg.id would resolve against.
  await teamStore().setJSON("wp-snapshot", { leads: [{ id: "lead-42", company: "Acme Dental" }], manual: [] });

  const r = await queueSebastienAction("comment", { leadId: "lead-42", text: "Gmail draft confirmed created -- ready for Tania to review and send.", tag: "lightgrey", __by: "eva" });
  assert.equal(r.error, undefined, "a valid lightgrey comment from eva must not be rejected: " + JSON.stringify(r));
  assert.equal(r.item.tag, "lightgrey", "the tag must survive exactly as given, not fall back to the 'note' default");
  assert.equal(r.item.leadId, "lead-42");
  assert.equal(r.item.by, "eva");

  // And it must actually have been persisted to the real queue pollSebastienQueue() reads from.
  const idx = await teamStore().get("sebq-index", { type: "json" });
  assert.ok(Array.isArray(idx) && idx.some((x) => x.id === r.item.id && x.tag === "lightgrey"), "the queued item must be findable in sebq-index");
});
