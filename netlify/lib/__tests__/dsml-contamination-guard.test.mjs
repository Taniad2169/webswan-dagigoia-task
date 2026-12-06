// Dec 6 2026: a real contaminated Gmail draft reached Tania (the Iconic Plastic Surgery compliance email)
// with garbled tool-call-like markup sitting above the actual body text. Root cause: nothing between the raw
// model text and agent-actions.mjs's own `clean()` ever checked for anything beyond control characters and
// length -- any model output, however malformed, went straight to Gmail. containsToolArtifact() is the new
// guard that rejects a draft/reply body carrying that kind of artifact before it reaches scriptCall/Gmail.
import test from "node:test";
import assert from "node:assert/strict";
import { containsToolArtifact } from "../agent-actions.mjs";

test("containsToolArtifact: catches the real contaminated draft's exact markup shape", () => {
  const contaminated = [
    "< | | DSML | | calls>",
    "< | | DSML | | invoke name=\"bash\">",
    "< | | DSML | | parameter name=\"command\" string=\"true\">echo check</ | | DSML | | parameter>",
    "</ | | DSML | | invoke>",
    "</ | | DSML | | calls>",
    "",
    "I was looking at your Iconic Plastic Surgery site this morning and two things stood out.",
  ].join("\n");
  assert.ok(containsToolArtifact(contaminated), "the garbled DSML block must be flagged");
});

test("containsToolArtifact: catches other real tool-call-shaped leaks (function_calls, invoke, tool_call, tool_use)", () => {
  assert.ok(containsToolArtifact("<function_calls>\n<invoke name=\"bash\">"));
  assert.ok(containsToolArtifact("</invoke></function_calls>"));
  assert.ok(containsToolArtifact("<tool_call>{\"name\":\"x\"}</tool_call>"));
  assert.ok(containsToolArtifact("<tool_use>x</tool_use>"));
  assert.ok(containsToolArtifact("<think>reasoning here</think>"));
});

test("containsToolArtifact: never flags ordinary prose, even words that overlap (invoice, think, attachment)", () => {
  assert.equal(containsToolArtifact("I think your contact form is sending patient details to a third party."), false);
  assert.equal(containsToolArtifact("Please review the attached invoice and let us know if you have questions."), false);
  assert.equal(containsToolArtifact("Our findings and the attached audit report are ready for your review."), false);
  assert.equal(containsToolArtifact(""), false);
  assert.equal(containsToolArtifact(null), false);
});

test("containsToolArtifact: catches the bare '| | WORD | |' shape on its own, without angle brackets", () => {
  assert.ok(containsToolArtifact("some text | | DSML | | more text"));
});
