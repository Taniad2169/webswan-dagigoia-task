// Dec 8 2026 (Tania): the three FIXED compliance-email templates. Paragraphs 1 and 3 are frozen, word for word; only paragraph 2
// (this prospect's own situation) is ever written per lead -- by Jonathan. Same wording as Sebastien's brain (item 50 in team.mjs).
export const P3 = "To help close this gap and reduce your exposure to state penalties and potential lawsuits, our compliance team can walk you through the right accessibility and privacy solution for your business. Rebecca will be reaching out shortly to set up a short appointment with Jonathan, our Compliance Intelligence Director (CID), who will go over the findings and your options directly.";
export const P1 = {
  A: "Under Title III of the Americans with Disabilities Act, businesses with a public website are expected to provide people with disabilities equal access to it, a standard the courts most often measure against WCAG, the Web Content Accessibility Guidelines. Separately, state privacy laws such as California's CCPA and CPRA require that any website collecting visitor data through cookies or tracking tools give visitors a clear way to control that tracking, usually a cookie consent banner with a direct 'reject all' option. Right now, your website shows neither an accessibility tool nor a cookie consent banner, which means both of these areas are currently unaddressed.",
  B_ADA: "Under Title III of the Americans with Disabilities Act, businesses with a public website are expected to provide people with disabilities equal access to it, a standard the courts most often measure against WCAG, the Web Content Accessibility Guidelines. Your website already has a cookie consent banner in place, which is a good start, but it shows no accessibility tool, and that leaves this exposure unaddressed.",
  B_COOKIE: "Your website already has an accessibility tool in place, which is a good start. But state privacy laws such as California's CCPA and CPRA also require that any website collecting visitor data through cookies or tracking tools give visitors a clear way to control that tracking, usually a cookie consent banner with a direct 'reject all' option, and right now your website shows no cookie consent banner, which leaves this area unaddressed.",
  C: "Under Title III of the Americans with Disabilities Act, businesses with a public website are expected to meet accessibility standards measured against WCAG, the Web Content Accessibility Guidelines, and under state privacy laws such as CCPA and CPRA, any cookie or tracking tool on a website must give visitors a clear, working way to control or reject that tracking. Both of these are active standards that your current setup does not fully meet."
};
// Tania, Dec 8 2026 -- three templates: A = neither an accessibility tool nor a cookie banner (default, always safe).
// B = they have ONE of the two and the other is missing (B_ADA: has a cookie banner, no accessibility tool; B_COOKIE: has an
// accessibility tool, no cookie banner) -- only picked when the notes explicitly say the present one IS there, never guessed.
// C = something is present but incomplete or broken (an accessibility tool missing elements, a cookie banner with no reject button).
export function pickComplianceTemplate(c = {}) {
  const t = String(c.note || c.findings || "");
  const widget = /\b(banner|widget|consent|accessib|ada tool|overlay)/i;
  if (/\b(reject[- ]?all|no reject|without (a )?reject|no (\"?reject\"? )?button|hidden|not (showing|displaying|loading)|broken|non[- ]?functional|doesn'?t work|missing (some |key )?(elements|selections|options|features))\b/i.test(t) && widget.test(t)) return "C";
  const hasCookie = /\b(has|have|with|shows?|showing|there is|installed)\b(?:(?!\bno\b|\bwithout\b)[^.;,]){0,25}\bcookie (consent )?(banner|notice|popup)/i.test(t) || /\bcookie (consent )?(banner|notice|popup) (is )?(present|installed|there|in place)/i.test(t);
  const hasAda = /\b(has|have|with|shows?|showing|there is|installed)\b(?:(?!\bno\b|\bwithout\b)[^.;,]){0,25}\b(accessibility|ada) (widget|tool|plugin|overlay|toolbar)/i.test(t) || /\b(accessibility|ada) (widget|tool|plugin|overlay) (is )?(present|installed|there|in place)/i.test(t);
  if (hasCookie && !hasAda) return "B_ADA";
  if (hasAda && !hasCookie) return "B_COOKIE";
  return "A";
}
export function buildComplianceBody(c, paragraph2, linksBlock = "") {
  const key = pickComplianceTemplate(c);
  return { template: key, body: [P1[key], String(paragraph2 || "").trim(), P3, linksBlock].filter(Boolean).join("\n\n") };
}
