// Dec 7 2026 -- "computer practice": run an agent's REAL prompt through a text model so Tania can rehearse with ZERO Cartesia minutes.
// Prompt = withPhoneRules(CALL_BLOCKS[agent]) + the live synced blocks (liveBlocksFor), with this call's {{vars}} filled in --
// the same assembly a real call gets. Only the voice differs (the browser reads the reply aloud).
import { CALL_BLOCKS } from "./call-scripts.mjs";
import { withPhoneRules } from "./phone-rules.mjs";
import { planTaskFor } from "./dialer-plan.mjs";

export const SIM_AGENTS = ["jenna", "jonathan", "rachel", "rebecca"];
const cl = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b-\u001f<>]/g, " ").trim().slice(0, n);

export function simVars(agent, c = {}) {
  const vertical = c.kind === "attorney" ? "attorney" : "doctor";
  let task = cl(c.task, 2500);
  if (agent === "jenna") task = planTaskFor("jenna", { name: cl(c.leadName, 120), business: cl(c.business, 160), state: cl(c.state, 2).toUpperCase(), vertical, tags: [vertical], campaign: "" }, cl(c.findings, 900) || "none listed");
  return { task, findings: cl(c.findings, 900) || "none listed", lead_name: cl(c.leadName, 120), lead_state: cl(c.state, 2).toUpperCase(), website: cl(c.website, 200), lead_email: "", lead_language: "English", lead_memory: "", call_mode: agent === "rachel" ? "inbound" : "outbound", campaign_label: "", campaign_script: "", spanish_script: "", appointment_set_at: "", appointment_time: "" };
}

// liveBlocks is passed in (it lives in a function module) so this stays import-light and testable.
export function buildSimPrompt(agent, c = {}, liveBlocks = []) {
  const code = CALL_BLOCKS[agent];
  if (!code || !SIM_AGENTS.includes(agent)) throw new Error("No practice script for " + agent);
  const base = withPhoneRules(code.join("\n\n"), agent);
  const pe = base.indexOf("### END PHONE RULES");
  const withBlocks = liveBlocks.length ? (pe >= 0 ? base.slice(0, pe + 19) + "\n\n" + liveBlocks.join("\n\n") + "\n\n" + base.slice(pe + 19).trim() : liveBlocks.join("\n\n") + "\n\n" + base) : base;
  const v = simVars(agent, c);
  return withBlocks.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k) => (k in v ? v[k] : ""));
}

export const SIM_FRAME = "\n\nPRACTICE SIMULATION: this is a typed rehearsal of a real phone call. Behave exactly as you would on the live call, following every rule above. Output ONLY the words you would speak aloud (no stage directions, no labels). If the rules say to stay silent, output exactly [SILENT]. The other person's lines are typed; text in [brackets] describes what you hear (e.g. [voicemail greeting], [phone menu]).";

export function simMessages(history) {
  return (Array.isArray(history) ? history : []).slice(-40).map((m) => ({ role: m.role === "agent" ? "assistant" : "user", content: cl(m.text, 800) || "..." })).filter((m) => m.content);
}
