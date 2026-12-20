import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Tania, Dec 19 2026: every call Rachel answers must leave a line in Mariska's chat.
const src = fs.readFileSync(new URL("../../functions/rachel-after-call.mjs", import.meta.url), "utf8");

test("rachel-after-call imports addMessages and tells Mariska about every answered call", () => {
  assert.match(src, /import \{ addMessages \} from "\.\.\/lib\/team\.mjs";/);
  assert.match(src, /addMessages\("mariska", \[\{ role: "user", kind: "handoff", from: "rachel"/);
});

test("Mariska is told BEFORE the 'nobody spoke' skip and before the email, so silent calls and email failures still reach her", () => {
  const tell = src.indexOf('addMessages("mariska"');
  const skip = src.indexOf("if (!said.trim()) continue;");
  const mail = src.indexOf('action: "mail"');
  assert.ok(tell > 0 && skip > tell, "Mariska line must come before the nobody-spoke skip");
  assert.ok(mail > skip, "email comes after");
});

test("the Mariska line is wrapped so a failure can never block the email, and carries the message-for-Tania flag", () => {
  const i = src.indexOf('addMessages("mariska"');
  const around = src.slice(i - 400, i + 900);
  assert.match(around, /try \{/);
  assert.match(around, /catch \(e\)/);
  assert.match(around, /MESSAGE FOR TANIA/);
});
