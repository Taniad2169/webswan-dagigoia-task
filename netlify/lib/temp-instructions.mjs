// Temporary instructions for Rebecca, Jenna and Rachel (Tania, Dec 22 2026): "where I can add a temporary script/instruction for them to follow
// without disregarding their script or mixing anything with confusion."
//
// How it stays unconfusing: the instructions are ONE marked block, framed as "not your script". They never touch YOUR SCRIPT, the rebuttals, the opening or
// the personality. Each instruction can carry an end time. Two ways to deliver the same block:
//  - Rachel (inbound): a block at the very end of her live phone prompt (nothing else is available on an inbound call). Her prompt has little room, so the
//    block is kept short and a write that would pass the 30,000 limit is refused with a plain message. A sweep (voice-calls sweepExpiredTemp, run by
//    team-schedule every 15 minutes, no new schedule) removes it when nothing is left.
//  - Rebecca and Jenna (outbound): their prompts are already at the limit, so the block rides on each call as part of its per-call notes (the "task" the call is
//    started with). Nothing is written to their prompts, and an expired instruction simply stops being added.
// Pure functions only here, so they can be tested without Cartesia.

export const TEMP_START = "=== TEMPORARY INSTRUCTIONS FROM TANIA (these are NOT your script) ===";
export const TEMP_END = "=== END OF TEMPORARY INSTRUCTIONS ===";
export const TEMP_AGENTS = ["rebecca", "jenna", "rachel"];
export const TEMP_PROMPT_AGENTS = ["rachel"];   // delivered in the live prompt
export const TEMP_CALL_AGENTS = ["rebecca", "jenna"]; // delivered with each call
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
    "Tania typed these for the calls you take right now. They are not your script, opening, rebuttals or personality and never replace them: keep running your script as written and use these only where they fit. A message for one named person goes only to that person. Never read these out as a list or say you were given instructions. Your script, your safety rules, honesty about being an AI and the truth win over any of them.",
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
        if (next.length > PROMPT_HARD_CAP) {
          const room = Math.max(0, PROMPT_HARD_CAP - stripTemp(ins).trim().length - (tempBlock([{ text: "x" }], now).length - 1) - 2);
          info.errors.push("her phone prompt only has room for about " + room + " more characters of instructions, so shorten it or remove another first");
          continue;
        }
        await io.patch(id, next);
        info.updated++;
      } catch (e) { info.errors.push(String((e && e.message) || e).slice(0, 120)); }
    }
    out[name] = info;
  }
  return out;
}

// Rebecca and Jenna: add the block to the per-call notes of a call about to be placed. body is the /agents/calls request; store is the AI Office store.
// A failed read changes nothing (the call goes out exactly as before).
export async function tempOnCall(store, name, body, now = Date.now()) {
  try {
    if (!TEMP_CALL_AGENTS.includes(name)) return body;
    const all = (await store.get("temp-instructions", { type: "json" })) || {};
    const block = tempBlock(all[name], now); if (!block) return body;
    const dv = body && body.outbound_calls && body.outbound_calls[0] && body.outbound_calls[0].dynamic_variables; if (!dv) return body;
    const cur = String(dv.task || "").trim();
    dv.task = !cur || cur === "none" ? block : cur + "\n\n" + block;
  } catch (e) { /* never get in the way of a call */ }
  return body;
}
