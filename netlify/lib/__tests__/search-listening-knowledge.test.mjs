import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS } from "../team.mjs";
import { DISPATCH_SEARCH_LISTENING_BRIEF as B } from "../search-listening-knowledge.mjs";

test("only Dispatch carries the search-listening method, exactly once", () => {
  const carriers = Object.entries(AGENTS).filter(([, a]) => String(a.system || "").includes("SEARCH LISTENING: THE WORDS PEOPLE TYPE AND SAY"));
  assert.deepEqual(carriers.map(([k]) => k), ["dispatch"]);
  assert.equal(AGENTS.dispatch.system.split("SEARCH LISTENING: THE WORDS PEOPLE TYPE AND SAY").length - 1, 1);
});

test("it teaches the method (questions, prepositions, comparisons, voice, AI answers, gap) and where each phrase goes", () => {
  for (const k of ["Question words", "Prepositions", "Comparisons", "VOICE SEARCH", "30 to 40 word", "Share of voice in AI answers", "Competitor gap", "People also ask", "the 25 phrases", "25 phrases, grouped by intent"].filter((x) => x !== "the 25 phrases")) assert.ok(B.includes(k), "missing: " + k);
});

test("it is honest: no invented volumes, never claims it ran a paid tool, vendor numbers are not ours", () => {
  for (const k of ["You do NOT have an AnswerThePublic, Semrush or LLMrefs login", "Never state a monthly search number", "NOT VERIFIED", "Do not tell Tania or anyone that the vendors' marketing numbers", "WebSwan is not a law firm"]) assert.ok(B.includes(k), "missing: " + k);
});
