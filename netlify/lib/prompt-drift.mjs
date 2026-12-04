// Tania, Dec 5 2026: config drift / version comparison for the Cartesia prompt-sync problem she found Dec 4 --
// George and Rachel showing "Synced" while already over the character cap, with none of that week's committed
// script changes actually live. Root cause (confirmed in rachel-after-call.mjs's syncScript(), Dec 3-4 comments):
// once an agent's live prompt already has all three managed blocks (HOW/SCRIPT/REBUTTALS) present, the old
// restructure() left them completely alone forever, even after the source changed -- "the Brain page is the
// master" was true in the wrong direction. This module is the read-only half of the fix: given whatever text
// is actually live (from Cartesia itself, or copy-pasted straight out of Voice Studio's Advanced panel), it
// reports exactly how that live text compares to the current, version-controlled source for that agent --
// never writes anything, never calls any network, so it's safe to run against anything and trivial to test.
import { CALL_BLOCKS, HOW_START, HOW_END, SCRIPT_START, SCRIPT_END, REB_START, REB_END } from "./call-scripts.mjs";
import { PERMANENT_CHAR_TARGET, PERMANENT_CHAR_HARD_CAP } from "./prompt-safeguards.mjs";

// Same block-finder call-scripts.mjs's own restructure() uses (markers only count at the start of a line).
function findBlock(text, start, end) {
  const at = (s, m, from = 0) => { if (s.startsWith(m) && from === 0) return 0; const i = s.indexOf("\n" + m, from); return i < 0 ? -1 : i + 1; };
  const i = at(text, start), j = i >= 0 ? at(text, end, i + 1) : -1;
  return i >= 0 && j > i ? text.slice(i, j + end.length) : null;
}

// Compares one agent's LIVE assembled prompt text against CALL_BLOCKS[key] (the version-controlled source).
export function compareLiveToSource(liveText, key) {
  const text = String(liveText || "");
  const length = text.length;
  const code = CALL_BLOCKS[key];
  const report = {
    key, length,
    target: PERMANENT_CHAR_TARGET, hardCap: PERMANENT_CHAR_HARD_CAP,
    overTarget: length > PERMANENT_CHAR_TARGET, overHardCap: length > PERMANENT_CHAR_HARD_CAP,
    hasSource: !!code, blocks: {}, allBlocksPresent: null, allBlocksMatch: null, stale: null,
  };
  if (!code) return report; // no version-controlled script for this key (e.g. a comp-template-only agent) -- nothing to compare
  const defs = [["how", HOW_START, HOW_END, code[0]], ["script", SCRIPT_START, SCRIPT_END, code[1]], ["rebuttals", REB_START, REB_END, code[2]]];
  let allPresent = true, allMatch = true;
  for (const [name, start, end, expected] of defs) {
    const live = findBlock(text, start, end);
    const present = live != null;
    const matches = present && live === expected;
    if (!present) allPresent = false;
    if (!matches) allMatch = false;
    report.blocks[name] = { present, matches, liveLength: live ? live.length : 0, expectedLength: expected.length };
  }
  report.allBlocksPresent = allPresent;
  report.allBlocksMatch = allMatch;
  // "stale" = exactly the bug's signature: every block is there (so the old sync considered its job done and
  // never touched it again), but at least one no longer matches what's actually in source today.
  report.stale = allPresent && !allMatch;
  return report;
}

// Convenience for a whole sweep (e.g. several agents read back from Voice Studio in one browser session).
// `liveByKey` is { agentKey: liveText }.
export function compareAll(liveByKey) {
  const out = {};
  for (const [key, text] of Object.entries(liveByKey || {})) out[key] = compareLiveToSource(text, key);
  return out;
}
