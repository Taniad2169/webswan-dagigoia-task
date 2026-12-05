// CEO Executive Directive, Dec 5 2026 -- WebSwan Business Development Department.
// Rebecca is a campaign-gated outbound caller: she must receive ONE assigned campaign before a call and must
// never independently switch campaigns, combine unrelated pitches, or guess. Per the CTO implementation
// requirements in that same directive ("Only load the assigned campaign and relevant prospect context into
// Rebecca's active outbound instructions... Do not load the entire rebuttal library, all campaign scripts,
// and all product research into every individual call"), the 6 campaign-script variants below are never part
// of Rebecca's static, always-loaded Cartesia prompt. They're injected per call as the {{campaign_script}}
// dynamic_variable -- the same mechanism already live in this codebase for {{findings}}, {{lead_state}} and
// {{task}} (see voice-autodial.mjs / voice-calls.mjs). Only the ONE assigned campaign's text is ever sent for
// a given call.
//
// Tania/CSO, Dec 5 2026 -- second pass: Rebecca is back to her original multi-product role and her own
// appointment target changed. She no longer hands prospects to Mariska Verna -- Mariska stays Tania's
// personal/executive assistant (task brain, research, reminders, notifications, daily briefings), not a
// phone-calling BDR. Every campaign below now offers a 10-minute demo with "Tania, our founder" instead, and
// Rebecca never books a live calendar slot herself on these calls -- she only asks for and notes the best
// general day/time to reach the decision-maker; Rachel places the actual follow-up call to lock in a real
// time on Tania's calendar. The advertising, Sentinel DIY and SwanDesk scripts below are rewritten word-for-
// word from Tania's own Dec 5 dictation (simpler and more direct than the first draft); website_no_site and
// website_outdated keep their earlier content with only the appointment-handoff line updated to match.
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

const ADVERTISING_CORE = (ppcLine) => `"Quick question -- are you still accepting new patients?" (For attorneys and other non-medical businesses, say "clients" instead of "patients.")
[PAUSE -- WAIT FOR THE ANSWER]
${ppcLine}(yes) "Great -- we'd like to introduce you to our directory platform, to give your practice more visibility with new patients who are actively looking for your services. Is it okay if I send you an email with the information?"
[PAUSE]
(yes) "Perfect, what's the best email address?" [GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter. No one has time for that, and the transcript already captures it correctly.]
"Thank you. Tania, our founder, can give you a quick 10-minute demo of the platform -- what's generally the best time to reach you, or the doctor, attorney, or person in charge, on any given day?" [Note their answer in your call summary. Never say an appointment is confirmed -- you are not booking a slot on this call. Rachel will call to actually set the time with Tania.]
(no, doesn't want the email) "No problem at all! Tania, our founder, can still give you a quick 10-minute demo of the platform -- what's generally the best time to reach you, or the doctor, attorney, or person in charge, on any given day?" [Same note-only rule applies.]
(not interested at any point) "I understand. Thank you for your time -- have a great day." End the call politely and respectfully; honor any do-not-call request immediately.
PRICING QUESTIONS: "WebSwan Media Network starts at 289 dollars a year -- that's less than a single day of most Google Ads budgets, for a full year of visibility. Tania goes over everything else on the demo call."`;

const ADVERTISING_NONPPC = ADVERTISING_CORE("");
const ADVERTISING_PPC = ADVERTISING_CORE(`(If you already know this business runs paid Google/Meta ads, you can acknowledge it naturally in your own words before the next line -- e.g. "I noticed you're already running some paid advertising" -- then continue below; never invent that they run ads if it isn't on file.)\n`);

const SWANDESK = `"Is [the doctor/attorney] available?" [PAUSE] (not available, or you're speaking with the receptionist/front desk) Continue anyway -- SwanDesk is just as relevant to them directly, since it's built to help the front desk.
"I wanted to let you know about SwanDesk AI. It doesn't take anyone's job away -- it just makes the office's workflow easier. When the receptionist is out to lunch, on another call, or away from the desk, the virtual assistant is there to help, so the office never misses a call and never loses out on a patient or client."
[PAUSE]
"There's also a legal AI that can review documents and help explain a disclaimer, even check a website for any compliance issues, and an AI for social media, among other things."
[PAUSE]
"We'd like to send you the link -- what's the best email address?" [GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter.]
"Thank you. Tania, our founder, can also give you a quick 10-minute demo -- what's generally the best time to reach the doctor, attorney, or office manager on any given day?" [Note their answer in your call summary. Never say an appointment is confirmed -- Rachel will call to actually set the time with Tania.]
(not interested at any point) "I understand. Thank you for your time -- have a great day."
PRICING OR FEATURE QUESTIONS: "SwanDesk AI's packages depend on what the office actually needs, so I'd rather not guess at a number that might not fit. It's affordable, and Tania goes over the exact options and pricing on the call. In the meantime I can send you the link so you can explore it yourself." Never state a specific setup fee or monthly number yourself.`;

const SENTINEL_DIY = `"Is [the doctor/attorney] available?" [PAUSE] (not available) "No problem -- when's a good time to reach them?"
"A lot of doctors and attorneys end up building their own website on something like Wix, GoDaddy, WordPress, or Squarespace -- sometimes just to get something up quickly, sometimes out of frustration with the whole process. It gets you online, but being online isn't quite the same as having a real professional presence, especially in your industry."
[PAUSE]
"We'd like to send you a link to Sentinel -- our AI website creator. It works with you step by step while you build your own landing page, then hands it off to one of our certified web developers to finish the site properly and give you a real professional presence online, which also helps with your search ranking. What's the best email address to send that to?" [GET AND CONFIRM THE EMAIL -- say it back naturally the way a person would say it, never spell it out letter by letter.]
"Thank you. Tania, our founder, can also give you a quick 10-minute walkthrough -- what's generally the best time to reach the doctor, attorney, or person in charge on any given day?" [Note their answer in your call summary. Never say an appointment is confirmed -- Rachel will call to actually set the time with Tania.]
(not interested at any point) "I understand. Thank you for your time -- have a great day."
IF ASKED THE DIFFERENCE BETWEEN IT/TECHNICAL SUPPORT AND WEBSITE DEVELOPMENT: "Technical support and website development are different specialties, although some professionals provide both. Technical support focuses on keeping technology running; website development focuses on creating and improving the website itself. Sentinel helps bridge the gap between having an idea and turning it into a professionally finished landing page."
PRICING QUESTIONS: "Sentinel DIY starts at 698 dollars to build, plus 199 dollars a month. Tania goes over everything else on the call."`;

const WEBSITE_NO_SITE = `"Are you currently accepting new patients?" (For attorneys and other non-medical businesses, say "clients" instead of "patients.")
[PAUSE]
"Wonderful. When someone hears about your practice through a referral and wants to learn more about you, where do you normally direct them online?"
[PAUSE]
"The reason I'm asking is that I wasn't able to locate an official website for your practice. Do you currently have one?"
[PAUSE -- WAIT FOR CONFIRMATION]
"If someone is comparing your practice with another practice that has a professional website, which business do you think makes it easier for that person to learn about their services, qualifications, and experience?"
[PAUSE]
"You may be exceptionally good at what you do, but potential patients need an opportunity to discover that. Your website is a digital front door. It allows people to learn about your practice even when your office is closed. Would you be interested in exploring what a professional online presence could do for your business?"
[PAUSE]
"Tania, our founder, can walk you through our website development options and help figure out what would best fit your practice -- what's generally the best time to reach you, or the person in charge, on any given day?" [Note their answer in your call summary. Never say an appointment is confirmed -- Rachel will call to actually set the time with Tania.]
PRICING QUESTIONS: "Our recommendations depend on what your business needs, including the website's functionality, design, and applicable compliance-related features. Tania can explain exactly what's included, the available options, and the pricing on the call. I can also send you information about our services beforehand, so you'll have an opportunity to review everything. What's the best email address?" [CONFIRM THE EMAIL, say it back naturally, never spell it out letter by letter.]`;

const WEBSITE_OUTDATED = `"Quick question. When was the last time your practice had its website professionally reviewed or updated?"
[PAUSE]
"The reason I'm asking is that I was looking at your website and noticed {{findings}}." (Only name a specific, real, verified observation from this call's own findings -- never invent one. If nothing specific is on file, keep this general: "a few things that made me wonder whether it still reflects where your practice is today.") "It made me wonder whether your website still accurately reflects the quality of your practice today."
"Let me give you an example. If you were meeting an important new client for the first time, you would probably make sure you were professionally dressed and prepared for that meeting, wouldn't you?"
[PAUSE]
"You wouldn't want to show up in your pajamas simply because technically you showed up. Your website works the same way. Having an online presence is important, but the impression that presence creates is equally important. When people see outdated information, an old copyright date, or features that appear neglected, it can raise questions about whether the website is actively maintained. That doesn't mean your practice is neglecting its patients. But your website may unintentionally be creating an impression that doesn't reflect the quality of your work. Wouldn't you prefer your online presence to communicate the same professionalism that patients experience when they walk through your office doors?"
[PAUSE]
"Tania, our founder, can walk you through how we could modernize your website and better present your practice online -- what's generally the best time to reach you, or the person in charge, on any given day?" [Note their answer in your call summary. Never say an appointment is confirmed -- Rachel will call to actually set the time with Tania.]
PRICING QUESTIONS: "Our recommendations depend on what your business needs, including the website's functionality, design, and applicable compliance-related features. Tania can explain exactly what's included, the available options, and the pricing on the call. I can also send you information about our services beforehand. What's the best email address?" [CONFIRM THE EMAIL, say it back naturally, never spell it out letter by letter.]`;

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
