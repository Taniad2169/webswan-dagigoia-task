// Tania, Dec 21 2026: Jennifer laughs at jokes, answers casual questions truthfully, gives a Haitian or diabetic-friendly
// recipe, and speaks Caribbean Spanish and Brazilian Portuguese. The text rides on every call through clientInfo() in
// voice-tools.mjs. clientInfo is not exported, so this runs the real function from the source with a fake store.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const SRC = fs.readFileSync(new URL("../../functions/voice-tools.mjs", import.meta.url), "utf8");

function loadClientInfo() {
  const style = SRC.match(/const CALLER_STYLE = `[\s\S]*?`;/);
  const fn = SRC.match(/async function clientInfo\(store, called\) \{[\s\S]*?\n\}\n/);
  assert.ok(style, "CALLER_STYLE constant is in voice-tools.mjs");
  assert.ok(fn, "clientInfo function is in voice-tools.mjs");
  const ctx = vm.createContext({});
  vm.runInContext(style[0] + "\n" + fn[0] + "\nthis.clientInfo = clientInfo;", ctx);
  return ctx.clientInfo;
}

const client = {
  jennLine: "+14155550123", active: true, plan: "full499", providerName: "Dr. Test", type: "doctor",
  practiceName: "Test Family Practice", officePhone: "(555) 010-0000", hours: "Mon-Fri 9-5",
};
const store = { get: async () => [client] };

test("an answered office call carries the style block, once, before the safety line", async () => {
  const out = await loadClientInfo()(store, "+14155550123");
  assert.equal(out.split("HOW YOU SOUND ON THE PHONE").length - 1, 1);
  const styleAt = out.indexOf("HOW YOU SOUND ON THE PHONE");
  const safetyAt = out.indexOf("Never give medical or legal advice");
  assert.ok(styleAt > out.indexOf("Test Family Practice"), "after the office facts");
  assert.ok(safetyAt > styleAt, "the safety line stays last");
  assert.ok(out.trimEnd().endsWith(out.slice(safetyAt).trimEnd()));
});

test("the block covers jokes, truthful answers, both recipe kinds and the three language rules", async () => {
  const out = await loadClientInfo()(store, "+14155550123");
  for (const need of [
    "laugh naturally", "I'm not sure", "AI assistant", "soup joumou", "griot", "diri ak djon djon", "epis",
    "DIABETIC-FRIENDLY", "rough estimate", "not medical or dietary advice", "Caribbean Spanish", "arroz congr",
    "la bandera", "Brazilian Portuguese", "feijoada", "consulta",
  ]) assert.ok(out.includes(need), "missing: " + need);
});

test("a number with no office gets no style block and no recipe talk", async () => {
  const out = await loadClientInfo()(store, "+14155559999");
  assert.ok(!out.includes("HOW YOU SOUND ON THE PHONE"));
});

test("no vendor names and no fake medical claims in the block", () => {
  const style = SRC.match(/const CALLER_STYLE = `([\s\S]*?)`;/)[1];
  assert.ok(!/cartesia|elevenlabs|twilio|vapi|bland/i.test(style), "vendor name in the brain text");
  assert.ok(!/HIPAA.?(certified|compliant)/i.test(style));
  assert.ok(!/\$\{/.test(style), "no template placeholders inside the block");
});
