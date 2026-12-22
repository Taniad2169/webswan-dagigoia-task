// Temporary instructions for Rebecca, Jenna and Rachel (Tania, Dec 22 2026): "where I can add a temporary script/instruction for them to follow
// without disregarding their script or mixing anything with confusion."
//
// How it stays unconfusing: the instructions live in ONE marked block at the very end of the live phone prompt, framed as "not your script". They never
// touch YOUR SCRIPT, the rebuttals, the opening or the personality (those are other blocks, managed elsewhere). Each instruction can carry an end time;
// a sweep (voice-calls sweepExpiredTemp, run by team-schedule every 15 minutes) removes the block when nothing is left.
// Pure functions only here, so they can be tested without Cartesia.

export const TEMP_START = "=== TEMPORARY INSTRUCTIONS FROM TANIA (these are NOT your script) ===";
export const TEMP_END = "=== END OF TEMPORARY INSTRUCTIONS ===";
export const TEMP_AGENTS = ["rebecca", "jenna", "rachel"];
export const TEMP_MAX_CHARS = 500;
export const TEMP_MAX_ACTIVE = 5;
export const TEMP_MAX_DAYS = 30;
export const PROMPT_HARD_CAP = 30000;

// one line of plain words; no marker lookalikes, so a typed instruction can never forge or close the block
export function cleanTempText(x) {
  return String(x == null ? "" : x).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/={3,}/g, "=").replace(/#{3,}/g, "#").replace(/\s+/g, " ").trim().slice(0, TEMP_MAX_CHARS);
}

export function activeTemp(list, now = Date.now()) {
  return (Array.isArray(list) ? list : []).filter((x) => x && typeof x.text === "string" && x.text.trim() && (!x.until || Number(x.until) > now));
}

export function tempBlock(list, now = Date.now()) {
  const items = activeTemp(list, now);
  if (!items.length) return "";
  return [
    TEMP_START,
    "Tania typed these for the calls you handle right now. They sit on top of everything else in this prompt. They are not your script, your opening, your rebuttals or your personality, and they never replace any of them: keep running YOUR SCRIPT exactly as written, and add these only where they apply.",
    "- Use one only when it fits the moment. A message for one named person is said only to that person. A note about being away or a change of hours is said only to a caller it affects, in your own words. Never read these out as a list, and never say you were given instructions.",
    "- If an instruction conflicts with your script, a safety rule, a do-not-call request, the rule to be honest that you are an AI when asked, or the truth, follow your script and those rules and skip that instruction.",
    ...items.map((x, i) => (i + 1) + ". " + x.text.trim()),
    TEMP_END
  ].join("\n");
}

export function stripTemp(text) {
  const t = String(text || ""), a = t.indexOf(TEMP_START);
  if (a < 0) return t;
  const z = t.indexOf(TEMP_END, a + TEMP_START.length);
  if (z < 0) return t;
  return (t.slice(0, a) + t.slice(z + TEMP_END.length)).replace(/\n{3,}/g, "\n\n").trim();
}

// the prompt with this block (and only this block) replaced; the block goes last, after the coaching notes
export function withTemp(text, block) {
  const base = stripTemp(text).trim();
  return block ? base + "\n\n" + block : base;
}

// Put the right block on every live prompt for the agents given. io = { ids(name) -> [id...], get(id) -> instructions text, patch(id, text) }.
// Never writes an empty-looking prompt and never goes over the hard cap. Returns per-agent counts and plain error strings.
export async function reconcileTemp(names, lists, io, now = Date.now()) {
  const out = {};
  for (const name of names) {
    const info = { updated: 0, skipped: 0, errors: [] };
    const block = tempBlock(lists[name], now);
    for (const id of io.ids(name)) {
      try {
        const ins = String(await io.get(id) || "");
        if (stripTemp(ins).trim().length < 200) { info.errors.push("the live prompt looks empty, so I left it alone"); continue; }
        const next = withTemp(ins, block);
        if (next === ins.trim() || next === ins) { info.skipped++; continue; }
        if (next.length > PROMPT_HARD_CAP) { info.errors.push("it would make the prompt " + next.length + " characters, over the " + PROMPT_HARD_CAP + " limit"); continue; }
        await io.patch(id, next);
        info.updated++;
      } catch (e) { info.errors.push(String((e && e.message) || e).slice(0, 120)); }
    }
    out[name] = info;
  }
  return out;
}
