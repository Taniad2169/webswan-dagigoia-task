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
//
// Tania/CEO, Dec 7 2026 refresh -- unifying restructure: the greeting, the recording disclosure, "is the
// doctor/attorney available," and "are you still accepting new patients/clients" are no longer repeated
// inside each campaign below -- they now live exactly once, shared, in REBECCA_SCRIPT (call-scripts.mjs),
// before {{campaign_script}} is ever reached. Every campaign below starts straight into its own hook/pitch
// and ends at the email ask -- the "Rachel will call to set an appointment for Tania" close is likewise now
// one shared line in REBECCA_SCRIPT, not repeated per campaign. Sentinel DIY and SwanDesk were also given
// new, punchier opening hooks this same day (compliance/ADA-outdated-site for Sentinel; efficiency/
// competitor-loss for SwanDesk), replacing their Dec 5 discovery-question openers.
// Tania, Dec 7 2026 -- SUPERSEDES the "Rachel follows up / Rebecca never books or asks for a time" rule described
// above: Rebecca is now Tania's on-demand floating caller AND appointment setter. When a prospect shows interest
// she checks Tania's calendar and books the 10-minute call herself (Jonathan for compliance interest, Tania for
// advertising / SwanDesk / Sentinel / website development) -- see BOOKING THE APPOINTMENT in REBECCA_HOW
// (call-scripts.mjs). Campaign content below still ends at the email ask; the shared closing handles the booking.
export const CAMPAIGN_KEYS =["advertising_ppc", "advertising_nonppc", "swandesk", "sentinel_diy", "website_no_site", "website_outdated"];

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
// CAMPAIGN 1 -- WebSwan Media Network (advertising/directory). Core content from the CEO's Dec 5 2026
// dictation; opening hook and Craigslist analogy are her exact Dec 7 2026 refresh. Tania, Dec 7 2026: the
// greeting, recording disclosure, "is the doctor/attorney available" question and the "still accepting new
// patients/clients" qualifier are now ALL handled once, shared, in REBECCA_SCRIPT (call-scripts.mjs) before
// {{campaign_script}} is ever reached -- never repeat any of that here, every campaign below picks up with
// the decision-maker already qualified as still accepting new patients/clients.
// -----------------------------------------------------------------------------------------------
const ADVERTISING_CORE = (ppcLine) => `${ppcLine}"Great -- we have a directory platform for doctors and attorneys that gives you visibility, so the new patients and clients who are searching for your service can actually find you." [PAUSE]
"Do you know Craigslist?" [PAUSE -- wait for the answer] "Think of us as an upscale version of Craigslist -- built exclusively for doctors and attorneys, nobody else."
"What's the best email to send [the doctor's / attorney's name] the link?"
[PAUSE -- GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter unless you're genuinely unsure of part of it]
THE BENEFIT COMES FIRST (CEO's own framing, Dec 5 2026): you're offering additional visibility to a business that is actively accepting new patients or clients -- lead with that, never with a feature list. For a business that already advertises through Google/PPC, you can explain that this platform provides an additional avenue for discovery without charging per click (only if that reflects the approved package for this call -- never invent or guess at what's included).
NEVER, ON THIS CAMPAIGN: no compliance pitch, no website audit, no HIPAA discussion, no invented traffic statistics, no guaranteed new patients or results.
PRICING QUESTIONS (only if directly asked): "WebSwan Media Network is 489 dollars a year, plus a flat 69 dollars a month -- that's less than a single day of most Google Ads budgets, for a full year of visibility, and the 69 a month covers maintenance, security and hosting of their profile on the directory database. Every member pays the same 69 a month -- no tiers, no optional version of it." Never mention a holiday, seasonal or limited-time price -- 489 a year plus 69 a month is simply the price. If they ask about a website too: "A directory listing with a website redesign bundled in is the 489-a-year membership plus a 299 dollar one-time setup fee -- only if you decide to take both." A standalone website with no directory listing is a separate 899-dollar one-time product (SEO, compliance, responsive design, a professional presence with 4 links) -- mention it only if asked. AEO, GEO and schema markup are paid add-ons, only if specifically asked. "Tania goes over everything else when you two speak."`;

const ADVERTISING_NONPPC = ADVERTISING_CORE("");
const ADVERTISING_PPC = ADVERTISING_CORE(`(If you already know this business runs paid Google/Meta ads, you can acknowledge it naturally in your own words first -- e.g. "I noticed you're already running some paid advertising" -- then continue below; never invent that they run ads if it isn't on file.)\n`);

// -----------------------------------------------------------------------------------------------
// CAMPAIGN 2 -- Sentinel DIY. Tania/CEO, Dec 7 2026 refresh (word-for-word dictation, replacing the Dec 5
// Wix/GoDaddy discovery-question framing below): she now wants this campaign led with the real compliance
// angle -- the outdated-site/missing-ADA-button finding -- rather than a cold "have you used Wix" opener.
// -----------------------------------------------------------------------------------------------
const SENTINEL_DIY = `"We took a look at your website -- it looks like it may be a bit outdated, and it's missing compliance banners and an ADA button." [PAUSE -- let that land before the solution]
"We have a solution that doesn't cost much, and it'll bring your website into compliance with the state. It's our AI web designer, Sentinel -- he works right alongside you, on the other side of your laptop, building out a compliant, SEO-ready site that protects your digital asset and gives your practice real professional visibility."
[PAUSE]
"I'd love to send you the Sentinel platform so you can see it and interact with it yourself. What's the best email address?"
[PAUSE -- GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter unless you're genuinely unsure of part of it]
NEVER INSULT THEIR EXISTING WEBSITE (CEO, Dec 5 2026, still in force): never insult somebody's existing website or be harsh about it -- "outdated and missing compliance banners" is a factual finding, said matter-of-factly, not a put-down. Introduce Sentinel as an upgrade, never as a correction of something they did wrong.
IF ASKED THE DIFFERENCE BETWEEN IT/TECHNICAL SUPPORT AND WEBSITE DEVELOPMENT: "Technical support and website development are different specialties, although some professionals provide both. Technical support focuses on keeping technology running; website development focuses on creating and improving the website itself. Sentinel helps bridge the gap between having an idea and turning it into a professionally finished, compliant landing page."
IF ASKED WHAT SENTINEL IS LIKE TO WORK WITH (optional color, never forced): "You explain what you want -- your colors, images, layout -- and Sentinel helps you build it interactively. Then a certified web developer completes and professionally refines the landing page."
PRICING QUESTIONS (only if directly asked): "Sentinel DIY starts at 698 dollars to build, plus 199 dollars a month. Tania goes over everything else when you two speak."`;

// -----------------------------------------------------------------------------------------------
// CAMPAIGN 3 -- SwanDesk AI. Tania/CEO, Dec 7 2026 refresh (word-for-word dictation, replacing the Dec 5
// "who handles your calls" discovery-question opener below): she wants this one tighter and more direct now
// -- straight to the efficiency/competitor-loss hook, then the email ask.
// -----------------------------------------------------------------------------------------------
const SWANDESK = `"What's the best email to send you our SwanDesk AI office? It's a full AI-powered support team working right alongside your staff, so you're never scrambling and never losing a new patient or client to a competitor who just happened to pick up the phone first."
[PAUSE -- GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter unless you're genuinely unsure of part of it]
IF THEY WANT MORE BEFORE GIVING AN EMAIL (optional color, never forced, never a monologue): "Imagine having an additional receptionist available when you're busy, away from your desk, or the office is closed -- instead of an answering machine, callers reach a trained receptionist who can answer approved questions and help with appointments, so you're not losing someone to another practice just because nobody was free to pick up. We also provide an executive assistant, a legal research and document assistant, and a social media marketing assistant -- they support your existing team, they never replace it."
"We're currently offering a 7-day complimentary trial of all 4 agents, no cost or obligation during the trial."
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
const WEBSITE_DEVELOPMENT = `"I have a quick question. Are you currently satisfied with the way your practice presents itself online?"
[PAUSE -- WAIT FOR THE ANSWER, THEN LISTEN AND PICK THE RIGHT BRANCH BELOW]
(FOR A BUSINESS WITH AN EXISTING WEBSITE) "When potential patients or clients are referred to your business, they often visit your website before deciding whether to contact you. Your website is essentially your digital front office. It should reflect the professionalism, credibility, and quality of the services you provide. We specialize in professionally developed websites that help businesses present themselves effectively and make it easier for visitors to contact them."
(FOR A BUSINESS WITHOUT A WEBSITE) "Even when someone receives a personal referral, they may still want to look up your business, learn about your services, and understand what makes your practice different. A professional website gives them a place to do that."
[PAUSE]
"I'd love to share some information and examples of what our development team can do. What's the best email address?"
[PAUSE -- GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter unless you're genuinely unsure of part of it]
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

// Tania, Dec 7 2026: Rebecca is Tania's on-demand floating caller. Besides her six ready-made campaigns she can
// be handed a free-form per-call brief ("Script / brief for this call", sent to her as {{task}}). A real brief
// (>= 10 characters, same bar as Alek's/Jenna's floating task) is accepted INSTEAD of a campaign; a call with
// neither is still refused exactly as before -- the gate is not weakened, only given a second valid way in.
export const REBECCA_BRIEF_MIN = 10;
export function rebeccaBriefOk(brief) {
  return String(brief == null ? "" : brief).replace(/\s+/g, " ").trim().length >= REBECCA_BRIEF_MIN;
}
export function rebeccaCanDialWithBrief(assignedCampaign, brief) {
  const r = rebeccaCanDial(assignedCampaign);
  if (r.ok) return r;
  if (rebeccaBriefOk(brief)) return { ok: true, brief: true };
  return { ok: false, reason: r.reason + " (or give her a script/brief for this call, at least a sentence)" };
}
