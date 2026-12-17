import test from "node:test";
import assert from "node:assert/strict";

// Tania, Dec 17 2026, her exact bug report: "baby mariska is not able to locate a lead i asked her to check on
// workpilot boo i have a manual lead i just entered for her to send to sebastien she couldn't locate it."
// Root cause: Mariska could already SEE a manual lead (leadsBrief lists every source, manual included, with
// its real id), but queueSebastienAction flatly refused her anything but "push", and push itself only ever
// looks in snap.leads (Lead Prospector), never snap.manual -- so there was no action that could actually move
// a manual lead to Sebastien. Fix: she may now also use kind="comment" with tag="lightgrey" (the one real
// "send to Sebastien" mechanism every other trigger already uses), and nothing else.
test("queueSebastienAction: Mariska can hand an existing manual lead to Sebastien via the lightgrey tag", async (t) => {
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
  // Seed a snapshot with a MANUAL lead only (no Lead Prospector leads) -- exactly Tania's reported scenario.
  await teamStore().setJSON("wp-snapshot", { leads: [], manual: [{ id: "man-1", company: "Test Dental", phone: "5551234567" }] });

  const ok = await queueSebastienAction("comment", { leadId: "man-1", text: "Send to Sebastien please", tag: "lightgrey", __by: "mariska" });
  assert.equal(ok.error, undefined, "Mariska's lightgrey hand-off on a manual lead must succeed: " + JSON.stringify(ok));
  assert.equal(ok.item.tag, "lightgrey");
  assert.equal(ok.item.leadId, "man-1");
  assert.equal(ok.item.by, "mariska");

  // She still can't use any other tag.
  const badTag = await queueSebastienAction("comment", { leadId: "man-1", text: "x", tag: "note", __by: "mariska" });
  assert.match(badTag.error || "", /lightgrey/i, "Mariska must be refused any tag other than lightgrey: " + JSON.stringify(badTag));

  // She still can't create, assign, or profile -- only push and the lightgrey comment.
  const create = await queueSebastienAction("create", { name: "New Biz", __by: "mariska" });
  assert.match(create.error || "", /push|hand/i, "Mariska must still be refused create: " + JSON.stringify(create));
  const assign = await queueSebastienAction("assign", { leadId: "man-1", agent: "rachel", __by: "mariska" });
  assert.match(assign.error || "", /push|hand/i, "Mariska must still be refused assign: " + JSON.stringify(assign));

  // Her original push slice (Lead Prospector cherry-picking) still works unchanged.
  await teamStore().setJSON("wp-snapshot", { leads: [{ id: "prospector-1", company: "Prospector Co", phone: "5559876543" }], manual: [] });
  const push = await queueSebastienAction("push", { leadId: "prospector-1", __by: "mariska" });
  assert.equal(push.error, undefined, "Mariska's original Lead Prospector push must still work: " + JSON.stringify(push));
});
