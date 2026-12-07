// CEO Executive Directive, Dec 5 2026 -- WebSwan Business Development Department. Rebecca is a campaign-
// gated outbound caller: she must receive ONE assigned campaign before a call and must never independently
// switch campaigns, combine unrelated pitches, or guess. Per the CTO implementation requirements in that
// same directive ("Only load the assigned campaign and relevant prospect context into Rebecca's active
// outbound instructions... Do not load the entire rebuttal library, all campaign scripts, and all product
// research into every individual call"), the 6 campaign-script variants below are never part of Rebecca's
// static, always-loaded Cartesia prompt (that lives in netlify/lib/call-scripts.mjs's REBECCA_HOW/SCRIPT/
// REBUTTALS). They're injected per call as the {{campaign_script}} dynamic_variable -- the same mechanism
// already live in this codebase for {{findings}}, {{lead_state}} and {{task}} (see voice-autodial.mjs /
// voice-calls.mjs). Only the ONE assigned campaign's text is ever sent for a given call.
//
// Tania/CEO, Dec 5 2026 -- final, word-for-word dictation, replacing the earlier draft: 4 campaigns, not 3
// (professional website development was missing from an earlier count and must not be omitted). Rebecca
// never hands prospects to Mariska -- Mariska has no outbound/inbound calling role of any kind now (CEO's
// own words: "Mariska is now exclusively the CEO's personal assistant... No commercial calls, no compliance
// calls, no telephone number required, no Cartesia agent purchase"). Every campaign below instead offers a
// brief conversation with "Tania, our founder" -- Rachel, our appointment coordinator, follows up to
// actually arrange it; Rebecca never books, confirms, or even asks for a day/time herself (CEO, Dec 5 2026:
// "remove the line... what's a good time? That creates confusion because Rebecca is not responsible for
// booking the appointment in this revised workflow. She may capture the prospect's preferred availability,
// but Rachel owns the actual appointment confirmation" -- so these scripts never ask for a time; if a
// prospect volunteers one unprompted, REBECCA_HOW in call-scripts.mjs already tells her to just note it for
// Rachel, never to ask for it).
//
// MANDATORY OPERATIONAL RULES (CEO, Dec 5 2026, apply to every campaign below and to her personality
// prompt in call-scripts.mjs): introduces herself as Rebecca, never Mariska; English and Spanish, by the
// prospect's own preference; loads only the assigned campaign; asks one question at a time and waits for
// the answer; communicates benefits rather than delivering an aggressive sales pitch; captures and
// naturally confirms the email address, clarifying only uncertain characters; gives approved pricing when
// directly requested, never invents discounts, features or guarantees; explains that Rachel will follow up
// to coordinate the appointment; never claims an email has been sent until delivery is confirmed; respects
// refusals and opt-outs immediately; operates on-demand only, under CEO authorization (dialer-mode.mjs
// already gates her to human-triggered, on-demand dialing only -- unchanged by this rewrite).
//
// These scripts are conversational frameworks, not word-for-word scripts to recite flatly (CEO's own
// words): she must pause, listen, and adapt to what the prospect actually says, while still hitting the
// required beats (the recording disclosure, the real question, the benefit, the email capture, the
// Rachel/Tania handoff) every call.
export const CAMPAIGN_KEYS = ["advertising_ppc", "advertising_nonppc", "swandesk", "sentinel_diy", "website_no_site", "website_outdated"];

export const CAMPAIGN_LABELS = {
  advertising_ppc: "WebSwan Media Network (advertising) -- business already runs verified PPC",
  advertising_nonppc: "WebSwan Media Network (advertising) -- no verified PPC on file",
  swandesk: "SwanDesk AI -- AI-powered office assistants",
  sentinel_diy: "Sentinel DIY -- assisted website design",
  website_no_site: "Professional website development -- no verified website on file",
  website_outdated: "Professional website development -- verified outdated/neglected website",
};

// PLACEHOLDER -- Tania must supply the real, verified URLs before any of this goes live. Never invented;
// campaignScriptFor() and the dynamic_variables wiring both surface a clear "not yet configured" flag instead
// of a fake link if one of these is still empty.
export const PRODUCT_LINKS = {
  advertising_ppc: "",
  advertising_nonppc: "",
  swandesk: "",
  sentinel_diy: "",
  website_no_site: "",
  website_outdated: "",
};

// -----------------------------------------------------------------------------------------------
// CAMPAIGN 1 -- WebSwan Media Network (advertising). Word-for-word from the CEO's Dec 5 2026 dictation.
// -----------------------------------------------------------------------------------------------
const ADVERTISING_CORE = (ppcLine) => `"Hi, this is Rebecca. How's it going?"
[PAUSE -- WAIT FOR THE RESPONSE]
[DELIVER THE REQUIRED RECORDING DISCLOSURE HERE, AT THE LEGALLY REQUIRED TIME]
"I have a quick question. Is your practice currently accepting new patients?" (For attorneys and other non-medical businesses, ask about "clients" instead of "patients.")
[PAUSE -- WAIT FOR THE ANSWER]
${ppcLine}(yes) "Wonderful. We have an online advertising platform designed to give professional practices additional visibility and help people looking for your services discover your business. Our platform caters to medical professionals, including doctors and dentists, as well as attorneys and other professional businesses. I'd love to share the platform with you so you can see how it works. What's the best email address to send you the information?"
[PAUSE -- GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter unless you're genuinely unsure of part of it]
"Thank you. Rachel, our appointment coordinator, will follow up to arrange a brief conversation with Tania, our founder, who can show you how the platform works for your practice. Have a wonderful day."
(not accepting new patients/clients, or not interested) "I understand. Thank you for your time -- have a great day." End the call politely and respectfully; honor any do-not-call request immediately.
THE BENEFIT COMES FIRST (CEO's own framing, Dec 5 2026): you're offering additional visibility to a business that is actively accepting new patients or clients -- lead with that, never with a feature list. For a business that already advertises through Google/PPC, you can explain that this platform provides an additional avenue for discovery without charging per click (only if that reflects the approved package for this call -- never invent or guess at what's included).
NEVER, ON THIS CAMPAIGN: no compliance pitch, no website audit, no HIPAA discussion, no invented traffic statistics, no guaranteed new patients or results.
PRICING QUESTIONS (only if directly asked): "WebSwan Media Network starts at 289 dollars a year -- that's less than a single day of most Google Ads budgets, for a full year of visibility. Tania goes over everything else when you two speak."`;

const ADVERTISING_NONPPC = ADVERTISING_CORE("");
const ADVERTISING_PPC = ADVERTISING_CORE(`(If you already know this business runs paid Google/Meta ads, you can acknowledge it naturally in your own words before the next line -- e.g. "I noticed you're already running some paid advertising" -- then continue below; never invent that they run ads if it isn't on file.)\n`);

// -----------------------------------------------------------------------------------------------
// CAMPAIGN 2 -- Sentinel DIY. Word-for-word from the CEO's Dec 5 2026 dictation.
// -----------------------------------------------------------------------------------------------
const SENTINEL_DIY = `"Hi, this is Rebecca. How's it going?"
[PAUSE -- WAIT FOR THE RESPONSE]
[DELIVER THE REQUIRED RECORDING DISCLOSURE HERE, AT THE LEGALLY REQUIRED TIME]
"Have you ever used a website building platform like Wix, GoDaddy, or Squarespace?"
[PAUSE -- WAIT FOR THE ANSWER]
"How was your experience? Were you able to create everything yourself, or did you eventually need professional assistance?"
[PAUSE -- listen to their actual answer; use it, don't just plow through to the next line]
"We've developed a different approach called Sentinel DIY. Instead of struggling with templates on your own, you have an AI assistant working alongside you. You explain what you want, including your colors, images, and layout, and Sentinel helps you create it interactively. Then a certified web developer completes and professionally refines your landing page."
[PAUSE]
"Having an online presence is important, but how your business presents itself online is equally important. Think about meeting a new patient or client. You wouldn't normally show up to a professional appointment wearing pajamas, would you?"
[PAUSE -- WAIT FOR THE RESPONSE]
"Your website is often your first impression. It should reflect the same professionalism that you provide in person. I'd love to send you the Sentinel platform so you can interact with it yourself. What's the best email address?"
[PAUSE -- GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter unless you're genuinely unsure of part of it]
"Wonderful. Rachel will follow up to coordinate a brief appointment with Tania, our founder and certified web developer, to answer your questions and explain how we can assist you."
(not interested at any point) "I understand. Thank you for your time -- have a great day." End the call politely and respectfully; honor any do-not-call request immediately.
NEVER INSULT THEIR EXISTING WEBSITE (CEO, Dec 5 2026): never insult somebody's existing website or assume that everyone who uses Wix had a bad experience -- use the discovery questions above to understand their actual experience, then introduce Sentinel as an alternative, not a correction.
IF ASKED THE DIFFERENCE BETWEEN IT/TECHNICAL SUPPORT AND WEBSITE DEVELOPMENT: "Technical support and website development are different specialties, although some professionals provide both. Technical support focuses on keeping technology running; website development focuses on creating and improving the website itself. Sentinel helps bridge the gap between having an idea and turning it into a professionally finished landing page."
PRICING QUESTIONS (only if directly asked): "Sentinel DIY starts at 698 dollars to build, plus 199 dollars a month. Tania goes over everything else when you two speak."`;

// -----------------------------------------------------------------------------------------------
// CAMPAIGN 3 -- SwanDesk AI. Word-for-word from the CEO's Dec 5 2026 dictation.
// -----------------------------------------------------------------------------------------------
const SWANDESK = `"Hi, this is Rebecca. How's it going?"
[PAUSE -- WAIT FOR THE RESPONSE]
[DELIVER THE REQUIRED RECORDING DISCLOSURE HERE, AT THE LEGALLY REQUIRED TIME]
"I have a quick question. When you're assisting someone, answering another telephone call, or taking your lunch break, who handles the incoming calls that you cannot answer?"
[PAUSE -- WAIT FOR THE RESPONSE]
"The reason I'm asking is that we've developed an AI-powered business support team designed to work alongside your existing staff, not replace them. Imagine having an additional receptionist available when you're busy, away from your desk, or when the office is closed. Instead of reaching an answering machine, callers can speak with a trained receptionist who can answer approved questions and assist with appointments. That could help prevent a potential patient or client from calling another practice simply because nobody was available to assist them. We also provide an executive assistant, a legal research and document assistant, and a social media marketing assistant to help your existing team accomplish more. They're there to support you, not take your job."
[PAUSE]
"We're currently offering a 7-day complimentary trial of all 4 agents, with no cost or obligation during the trial. I'd love to send you the platform so you can explore the team and see how it works. What's the best email address to send you the information?"
[PAUSE -- GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter unless you're genuinely unsure of part of it]
"Wonderful. Rachel will follow up to coordinate a brief demonstration with Tania, our founder, who can answer your questions and show you how SwanDesk AI could support your office."
(not interested at any point) "I understand. Thank you for your time -- have a great day." End the call politely and respectfully; honor any do-not-call request immediately.
7-DAY TRIAL -- ENGINEERING GATE (Tania/CEO, Dec 5 2026, mandatory before this campaign goes live): this is a new CEO-authorized promotional offer. Do not promote it until engineering has verified the actual registration/billing system supports it -- usage limits, trial expiration, the onboarding process, and that no automatic charge happens without authorization. If that verification hasn't happened yet, do not mention the 7-day trial on a real call; flag it and escalate instead of guessing.
YOUR PRODUCT KNOWLEDGE -- enough to answer a question, never enough to recite a job description on every call: Jennifer (AI receptionist) answers calls, handles approved questions, assists with appointments, and provides after-hours/overflow coverage -- she must never present herself as an emergency medical service or give unauthorized medical advice. Eva (executive assistant) helps with emails, calendars, research, reports, administrative tasks and executive organization. Jonathan (legal research and document assistant -- never call him a lawyer or imply he's a licensed attorney) assists with contract summaries, disclaimers, legal research and document preparation, and refers anything requiring real legal advice to a qualified attorney. Rosie (social media marketing assistant) creates content, graphics, promotional campaigns and Google Business Profile content according to the business owner's own instructions.
PRICING OR FEATURE QUESTIONS (only if directly asked): "SwanDesk AI's packages depend on what the office actually needs, so I'd rather not guess at a number that might not fit. It's affordable, and Tania goes over the exact options and pricing when you two speak. In the meantime I can send you the link so you can explore it yourself." Never state a specific setup fee or monthly number yourself.`;

// -----------------------------------------------------------------------------------------------
// CAMPAIGN 4 -- Professional website development. Word-for-word from the CEO's Dec 5 2026 dictation.
// Tania/CEO, Dec 5 2026: this ONE script now covers both the "no verified website on file" and the
// "verified outdated/neglected website" leads -- her dictated script already branches internally by
// whether the business has an existing site or not, so website_no_site and website_outdated below are
// deliberately the same script rather than two different ones (the old two-variant scripts are retired).
// -----------------------------------------------------------------------------------------------
const WEBSITE_DEVELOPMENT = `"Hi, this is Rebecca. How's it going?"
[PAUSE -- WAIT FOR THE RESPONSE]
[DELIVER THE REQUIRED RECORDING DISCLOSURE HERE, AT THE LEGALLY REQUIRED TIME]
"I have a quick question. Are you currently satisfied with the way your practice presents itself online?"
[PAUSE -- WAIT FOR THE ANSWER, THEN LISTEN AND PICK THE RIGHT BRANCH BELOW]
(FOR A BUSINESS WITH AN EXISTING WEBSITE) "When potential patients or clients are referred to your business, they often visit your website before deciding whether to contact you. Your website is essentially your digital front office. It should reflect the professionalism, credibility, and quality of the services you provide. We specialize in professionally developed websites that help businesses present themselves effectively and make it easier for visitors to contact them."
(FOR A BUSINESS WITHOUT A WEBSITE) "Even when someone receives a personal referral, they may still want to look up your business, learn about your services, and understand what makes your practice different. A professional website gives them a place to do that."
[PAUSE]
"I'd love to share some information and examples of what our development team can do. What's the best email address?"
[PAUSE -- GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter unless you're genuinely unsure of part of it]
"Thank you. Rachel, our appointment coordinator, will follow up to arrange a brief conversation with Tania, our founder, who can show you some examples and answer your questions."
(not interested at any point) "I understand. Thank you for your time -- have a great day." End the call politely and respectfully; honor any do-not-call request immediately.
PRICING QUESTIONS (only if directly asked): "Our recommendations depend on what your business needs, including the website's functionality, design, and applicable compliance-related features. Tania can explain exactly what's included, the available options, and the pricing when you two speak. I can also send you information about our services beforehand, so you'll have an opportunity to review everything. What's the best email address?" [CONFIRM THE EMAIL, say it back naturally, never spell it out letter by letter unless genuinely unsure of part of it.]`;

const WEBSITE_NO_SITE = WEBSITE_DEVELOPMENT;
const WEBSITE_OUTDATED = WEBSITE_DEVELOPMENT;

const CAMPAIGN_SCRIPTS = {
  advertising_ppc: ADVERTISING_PPC,
  advertising_nonppc: ADVERTISING_NONPPC,
  swandesk: SWANDESK,
  sentinel_diy: SENTINEL_DIY,
  website_no_site: WEBSITE_NO_SITE,
  website_outdated: WEBSITE_OUTDATED,
};

// The one place Rebecca's per-call campaign gets resolved. Never guesses, never falls back to a default
// campaign -- an unrecognized or missing key must stop the call from being placed at all (see rebeccaCanDial
// below), exactly per the CEO's "never independently switch campaigns... never guess" rule.
export function campaignScriptFor(key) {
  const k = String(key || "").trim();
  if (!k) return { ok: false, key: k, reason: "no campaign assigned -- Rebecca must never call without one" };
  if (!CAMPAIGN_SCRIPTS[k]) return { ok: false, key: k, reason: `unrecognized campaign "${k}" -- Rebecca must never guess or combine campaigns` };
  return { ok: true, key: k, label: CAMPAIGN_LABELS[k], script: CAMPAIGN_SCRIPTS[k], link: PRODUCT_LINKS[k] || "" };
}

// Pre-dial guard for the dialer -- mirrors the shape of industryCheck()'s {ok, reason} so it composes the
// same way in a skip-with-reason flow.
export function rebeccaCanDial(assignedCampaign) {
  const r = campaignScriptFor(assignedCampaign);
  return r.ok ? { ok: true } : { ok: false, reason: r.reason };
}

// CEO, Dec 6 2026: a real call for Rebecca must always carry one recognized campaign -- that rule is
// untouched -- but a declared practice call (Voice Studio's own Practice Call page, which sets practice: true)
// was never a campaign to begin with, and shouldn't be checked against the real campaign list at all.
// Extracted so voice-calls.mjs's "start" handler and this file's own tests exercise the exact same boolean,
// rather than the test re-deriving it by hand and silently drifting from the real gate.
export function rebeccaCampaignGateApplies(agentName, body) {
  return agentName === "rebecca" && !(body && body.practice === true);
}
