// Dec 8 2026 (Tania, her words): the compliance email is 3 paragraphs.
//  1 = the state regulation, penalty and lawsuits, with clickable links the prospect can verify (researched, links checked before use)
//  2 = THEIR situation (Sebastien, from his own inspection + Tania's ticked findings)
//  3 = fixed: findings + solutions go over in the 10-minute appointment; Rebecca calls to set it with the doctor / person in charge of compliance.
// Jonathan is not part of this email.
export const P3_DOCTOR = "We will go over the findings and discuss the solutions during a 10-minute appointment so you avoid any state penalty or lawsuit. Rebecca will be calling to set the appointment with the doctor or the person in charge of compliance for your practice.";
export const P3_FIRM = "We will go over the findings and discuss the solutions during a 10-minute appointment so you avoid any state penalty or lawsuit. Rebecca will be calling to set the appointment with the attorney or the person in charge of compliance for your firm.";
export const p3For = (c = {}) => (/\b(law|lawyer|attorney|legal|esq|llp|pllc|p\.?c\.?|counsel)\b/i.test(String(c.business || "") + " " + String(c.kind || "")) ? P3_FIRM : P3_DOCTOR);

// Pulls every URL out of a paragraph (markdown or bare) and checks each one actually answers. Anything that 404s, errors out
// or times out means the paragraph is not used -- a fabricated source link in a legal email is worse than no paragraph.
export function extractUrls(text) {
  return [...new Set((String(text || "").match(/https?:\/\/[^\s)\]>"']+/g) || []).map((u) => u.replace(/[.,;]+$/, "")))];
}
export async function verifyLinks(text, fetchFn = fetch) {
  const urls = extractUrls(text);
  if (!urls.length) return { ok: false, urls, bad: [], why: "no source links" };
  const bad = [];
  for (const u of urls.slice(0, 6)) {
    try {
      const r = await fetchFn(u, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(7000), headers: { "User-Agent": "Mozilla/5.0 (compatible; WebSwanLinkCheck/1.0)" } });
      if (!(r.status < 400 || r.status === 403 || r.status === 429)) bad.push(u + " (" + r.status + ")");
    } catch (e) { bad.push(u + " (unreachable)"); }
  }
  return { ok: bad.length === 0, urls, bad, why: bad.length ? "dead links: " + bad.join(", ") : "" };
}
export function buildComplianceBody(c, p1, p2, linksBlock = "") {
  return { body: [String(p1 || "").trim(), String(p2 || "").trim(), p3For(c), linksBlock].filter(Boolean).join("\n\n") };
}
