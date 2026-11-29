// Tania, Nov 28: for the Full Compliance Report (and the Full Report + Install bundle), Sentinell
// now shows the visitor which state their business is in, how "hot" that state is for ADA
// website-accessibility and cookie/privacy lawsuits, and the real statutory penalty exposure that
// applies there -- each with a source link, never an invented figure. Researched against the 2025
// year-end lawsuit-tracking reports (Seyfarth Shaw, UsableNet, AudioEye) and state-privacy-law
// comparison charts current as of late 2026. These are general compliance facts, not legal advice --
// Sentinell's own copy says so wherever this is shown.
//
// Coverage: a detailed, sourced entry for the states that drive almost all real-world exposure
// (the handful of states that combine the most lawsuit volume with their own statutory per-violation
// damages), a lighter note for the ~20 other states that now have a comprehensive consumer-privacy
// law (most follow Virginia's $7,500-per-violation, AG-only template), and a plain, accurate federal
// ADA note for the remaining states, which still carry real exposure (attorney's fees + an
// injunction) even with no state-specific dollar figure to cite.

const DETAILED = {
  CA: {
    name: "California",
    hot: true,
    lawsuitNote: "California and New York together account for roughly 4 in 10 website-accessibility lawsuits filed nationwide, and California's own Unruh Civil Rights Act is the single biggest reason why -- any ADA violation automatically counts as an Unruh Act violation too.",
    lawsuitSourceUrl: "https://blog.usablenet.com/ada-web-lawsuit-trends-2026",
    penaltyNote: "California's Unruh Civil Rights Act sets a $4,000 minimum statutory penalty per violation (plus the plaintiff's attorney's fees), even with no proof of actual harm. Cookie/tracking issues can separately trigger the California Invasion of Privacy Act (CIPA), which carries its own $5,000-per-violation statutory damages, and the CCPA/CPRA adds Attorney General fines of $2,500 (or $7,500 for an intentional violation).",
    penaltySourceUrl: "https://www.accessibility.works/california-unruh-act-website-accessibility/"
  },
  NY: {
    name: "New York",
    hot: true,
    lawsuitNote: "New York is the single most-sued state in the country for website accessibility -- its state courts alone accounted for well over a third of all state-level ADA website lawsuits in 2025.",
    lawsuitSourceUrl: "https://blog.usablenet.com/ada-web-lawsuit-trends-2026",
    penaltyNote: "New York has no fixed per-violation dollar minimum like California's, but the New York State and City Human Rights Laws allow uncapped compensatory damages, civil penalties, and the plaintiff's attorney's fees on top of federal ADA exposure -- which is a major reason the volume of suits here is so high.",
    penaltySourceUrl: "https://www.levelaccess.com/compliance-overview/new-york-human-rights-laws/"
  },
  FL: {
    name: "Florida",
    hot: true,
    lawsuitNote: "Florida is the #2 or #3 state for website-accessibility lawsuit filings nationwide, with hundreds filed in just the first half of 2025 alone.",
    lawsuitSourceUrl: "https://dev.to/verstian/ada-lawsuit-statistics-2025-2026-data-trends-and-what-businesses-must-know-2kp5",
    penaltyNote: "Florida has no per-violation statutory damages for ADA website claims (a federal Title III loss there means paying the plaintiff's attorney's fees and fixing the site under a court order), but Florida's own Digital Bill of Rights adds Attorney-General-enforced privacy penalties for larger businesses, and Florida's state courts are a very active venue for these suits regardless.",
    penaltySourceUrl: "https://dev.to/verstian/ada-lawsuit-statistics-2025-2026-data-trends-and-what-businesses-must-know-2kp5"
  },
  IL: {
    name: "Illinois",
    hot: true,
    lawsuitNote: "Illinois is a well-known lawsuit venue for any business that collects biometric data (fingerprint or face login, time clocks), thanks to its uniquely strict Biometric Information Privacy Act -- on top of ordinary federal ADA website exposure.",
    lawsuitSourceUrl: "https://www.foley.com/insights/publications/2023/02/bipa-potential-billion-dollar-exposure-illinois/",
    penaltyNote: "Illinois's BIPA carries statutory damages of $1,000 per negligent violation and $5,000 per intentional or reckless violation, plus attorney's fees -- this applies if the business handles biometric data; ordinary ADA website claims in Illinois otherwise follow the federal fee-shifting/injunction model.",
    penaltySourceUrl: "https://en.wikipedia.com/wiki/Biometric_Information_Privacy_Act"
  },
  TX: {
    name: "Texas",
    hot: false,
    lawsuitNote: "Texas sees meaningfully fewer website-accessibility filings than California, New York or Florida, but its own comprehensive privacy law and biometric statute both carry real teeth.",
    lawsuitSourceUrl: "https://blog.usablenet.com/ada-web-lawsuit-trends-2026",
    penaltyNote: "The Texas Data Privacy and Security Act is Attorney-General-enforced with a 30-day cure period and civil penalties up to $7,500 per violation; Texas also has its own biometric-identifier law (CUBI) with separate penalties if the site collects fingerprint or face data.",
    penaltySourceUrl: "https://www.sixfifty.com/blog/consumer-data-privacy-laws-by-state/"
  },
  PA: {
    name: "Pennsylvania",
    hot: true,
    lawsuitNote: "Pennsylvania (largely its federal courts in Philadelphia and Pittsburgh) is consistently one of the more active venues for ADA website-accessibility filings outside the New York/California/Florida cluster.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "Pennsylvania has no state-specific statutory damages for ADA website claims, so exposure runs through the federal ADA: attorney's fees for the losing defendant and a court-ordered fix, with no state privacy law yet adding its own per-violation fine.",
    penaltySourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/"
  },
  NJ: {
    name: "New Jersey",
    hot: true,
    lawsuitNote: "New Jersey is a frequent filing venue for ADA website lawsuits, often layered with its own state Law Against Discrimination claims for extra leverage.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "New Jersey's Law Against Discrimination allows uncapped compensatory and punitive damages plus attorney's fees (no fixed per-violation minimum), and New Jersey's own comprehensive privacy law adds Attorney-General civil penalties on top for data-handling violations.",
    penaltySourceUrl: "https://www.enzuzo.com/blog/us-state-privacy-laws"
  },
  GA: {
    name: "Georgia",
    hot: true,
    lawsuitNote: "Georgia is one of the more active Southeast states for ADA website-accessibility filings.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "Georgia has no state-specific statutory damages for ADA website claims yet, so exposure runs through the federal ADA's attorney's-fee-shifting and injunctive relief.",
    penaltySourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/"
  },
  CO: {
    name: "Colorado",
    hot: false,
    lawsuitNote: "Colorado sees far fewer website-accessibility lawsuits than the top states, but its privacy-law penalties are the steepest in the country.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "The Colorado Privacy Act is enforced as a deceptive trade practice with civil penalties up to $20,000 per violation (up to $50,000 if it involves an older adult's data) -- the highest per-violation ceiling of any state privacy law.",
    penaltySourceUrl: "https://www.sixfifty.com/blog/consumer-data-privacy-laws-by-state/"
  },
  VA: {
    name: "Virginia",
    hot: false,
    lawsuitNote: "Virginia sees relatively few website-accessibility lawsuits, but it was the second state (after California) to pass a comprehensive consumer-privacy law, and most other states have copied its penalty structure.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "The Virginia Consumer Data Protection Act allows Attorney-General civil penalties of up to $7,500 per violation, with a 30-day cure period.",
    penaltySourceUrl: "https://www.sixfifty.com/blog/consumer-data-privacy-laws-by-state/"
  },
  CT: {
    name: "Connecticut",
    hot: false,
    lawsuitNote: "Connecticut sees relatively few website-accessibility lawsuits, but its own privacy law is actively enforced by the state Attorney General.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "The Connecticut Data Privacy Act allows civil penalties of up to $5,000 per willful violation, enforced exclusively by the state Attorney General.",
    penaltySourceUrl: "https://www.sixfifty.com/blog/consumer-data-privacy-laws-by-state/"
  },
  UT: {
    name: "Utah",
    hot: false,
    lawsuitNote: "Utah sees relatively few website-accessibility lawsuits, but its privacy law carries a real per-violation fine.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "The Utah Consumer Privacy Act allows Attorney-General civil penalties of up to $7,500 per violation.",
    penaltySourceUrl: "https://natlawreview.com/article/state-privacy-comparison-what-are-penalties-violation-state-privacy-statutes"
  },
  DE: {
    name: "Delaware",
    hot: false,
    lawsuitNote: "Delaware sees relatively few website-accessibility lawsuits, but its privacy law is now in force with real financial exposure.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "The Delaware Personal Data Privacy Act allows civil penalties of up to $7,500 per violation.",
    penaltySourceUrl: "https://www.nge.com/client-services/intellectual-property/cybersecurity-data-privacy/state-privacy-developments/"
  },
  MA: {
    name: "Massachusetts",
    hot: true,
    lawsuitNote: "Massachusetts (largely its federal district court in Boston) is one of the more active New England venues for ADA website-accessibility filings.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "Massachusetts has no state-specific statutory damages for ADA website claims yet, so exposure runs through the federal ADA's attorney's-fee-shifting and injunctive relief, plus the state's own strict data-security regulations for any personal information it collects.",
    penaltySourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/"
  }
};

// States with a comprehensive consumer-privacy law in force as of late 2026 that aren't covered in
// detail above mostly follow Virginia's template: Attorney-General-only enforcement, a cure period,
// and civil penalties up to $7,500 per violation. Real, but genuinely similar state to state, so one
// shared note (clearly labeled as the common template, not an invented state-specific figure).
const PRIVACY_TEMPLATE_STATES = new Set(["NH", "NE", "KY", "RI", "IN", "IA", "MT", "OR", "TN", "MD", "MN"]);
const PRIVACY_TEMPLATE_NOTE = "This state's own comprehensive consumer-privacy law follows the common template most states have adopted: Attorney-General-only enforcement, a cure period before a fine applies, and civil penalties of up to $7,500 per violation.";
const PRIVACY_TEMPLATE_SOURCE = "https://www.sixfifty.com/blog/consumer-data-privacy-laws-by-state/";

// A few states had zero federal ADA Title III website lawsuits in 2025 -- worth saying plainly
// rather than leaving them identical to every other low-volume state.
const ZERO_FILING_STATES = new Set(["MT", "ND", "SD"]);

const STATE_NAMES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho",
  IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina",
  ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia",
  WI: "Wisconsin", WY: "Wyoming", DC: "District of Columbia"
};

export const STATE_OPTIONS = Object.keys(STATE_NAMES).map((code) => ({ code, name: STATE_NAMES[code] }));

// Returns { state, label, hot, lawsuitNote, lawsuitSourceUrl, penaltyNote, penaltySourceUrl } or null
// if the code isn't recognized. General compliance information, not legal advice -- callers should
// say so wherever this is displayed.
export function stateComplianceFacts(code) {
  const c = String(code || "").trim().toUpperCase();
  const name = STATE_NAMES[c];
  if (!name) return null;
  if (DETAILED[c]) return { state: c, label: name, ...DETAILED[c] };
  if (PRIVACY_TEMPLATE_STATES.has(c)) {
    return {
      state: c, label: name, hot: false,
      lawsuitNote: "This state sees far fewer website-accessibility lawsuits than California, New York or Florida.",
      lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
      penaltyNote: PRIVACY_TEMPLATE_NOTE,
      penaltySourceUrl: PRIVACY_TEMPLATE_SOURCE
    };
  }
  return {
    state: c, label: name, hot: false,
    lawsuitNote: ZERO_FILING_STATES.has(c)
      ? "This was one of only three states with no federal ADA website-accessibility lawsuits at all in 2025 -- but the ADA still applies here exactly as it does everywhere else."
      : "This state sees far fewer website-accessibility lawsuits than California, New York or Florida, and doesn't yet have its own comprehensive consumer-privacy law.",
    lawsuitSourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/",
    penaltyNote: "There's no state-specific statutory penalty here yet, but the federal ADA still applies to every business website nationwide: losing a case means paying the plaintiff's attorney's fees and fixing the site under a court order, with no state dollar cap to limit it.",
    penaltySourceUrl: "https://www.jdsupra.com/legalnews/ada-title-iii-federal-lawsuit-filings-2632226/"
  };
}
