// Dec 8 2026 (Tania): the three FIXED compliance-email templates. Paragraphs 1 and 3 are frozen, word for word; only paragraph 2
// (this prospect's own situation) is ever written per lead -- by Jonathan. Same wording as Sebastien's brain (item 50 in team.mjs).
export const P3 = "To help close this gap and reduce your exposure to state penalties and potential lawsuits, our compliance team can walk you through the right accessibility and privacy solution for your business. Rebecca will be reaching out shortly to set up a short appointment with Jonathan, our Compliance Intelligence Director (CID), who will go over the findings and your options directly.";
export const P1 = {
  A: "Under Title III of the Americans with Disabilities Act, businesses with a public website are expected to provide people with disabilities equal access to it, a standard the courts most often measure against WCAG, the Web Content Accessibility Guidelines. Separately, state privacy laws such as California's CCPA and CPRA require that any website collecting visitor data through cookies or tracking tools give visitors a clear way to control that tracking, usually a cookie consent banner with a direct 'reject all' option. Right now, your website shows neither an accessibility tool nor a cookie consent banner, which means both of these areas are currently unaddressed.",
  B: "Under Title III of the Americans with Disabilities Act, businesses with a public website are expected to provide people with disabilities equal access to it, a standard the courts most often measure against WCAG, the Web Content Accessibility Guidelines. This is a federal standard that applies no matter which state a business is in, and right now your website shows no accessibility tool in place, which leaves this exposure unaddressed.",
  C: "Under Title III of the Americans with Disabilities Act, businesses with a public website are expected to meet accessibility standards measured against WCAG, the Web Content Accessibility Guidelines, and under state privacy laws such as CCPA and CPRA, any cookie or tracking tool on a website must give visitors a clear, working way to control or reject that tracking. Both of these are active standards that your current setup does not fully meet."
};
// A: no tool and no banner (default, always safe). B: ONLY when the caller explicitly confirmed the state has no cookie-privacy law (never guessed).
// C: something is present but broken or incomplete (a banner without reject-all, a hidden or broken banner, a widget that is missing or non-functional).
export function pickComplianceTemplate(c = {}) {
  const t = String(c.note || c.findings || "");
  if (/\b(reject[- ]?all|no reject|without (a )?reject|hidden|not (showing|displaying|loading)|broken|non[- ]?functional|doesn'?t work|missing (key )?(selections|options))\b/i.test(t) && /\b(banner|widget|consent|accessib)/i.test(t)) return "C";
  if (c.noCookieLaw === true) return "B";
  return "A";
}
export function buildComplianceBody(c, paragraph2, linksBlock = "") {
  const key = pickComplianceTemplate(c);
  return { template: key, body: [P1[key], String(paragraph2 || "").trim(), P3, linksBlock].filter(Boolean).join("\n\n") };
}
