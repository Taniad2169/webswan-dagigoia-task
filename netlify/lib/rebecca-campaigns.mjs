// CEO Executive Directive, Dec 5 2026 -- WebSwan Business Development Department.
// Rebecca is a campaign-gated BDR: she must receive ONE assigned campaign before a call and must never
// independently switch campaigns, combine unrelated pitches, or guess. Per the CTO implementation
// requirements in that same directive ("Only load the assigned campaign and relevant prospect context into
// Rebecca's active outbound instructions... Do not load the entire rebuttal library, all campaign scripts,
// and all product research into every individual call"), the 6 campaign-script variants below are never part
// of Rebecca's static, always-loaded Cartesia prompt. They're injected per call as the {{campaign_script}}
// dynamic_variable -- the same mechanism already live in this codebase for {{findings}}, {{lead_state}} and
// {{task}} (see voice-autodial.mjs / voice-calls.mjs). Only the ONE assigned campaign's text is ever sent for
// a given call.
//
// Word-for-word content below is transcribed from Tania's Dec 5 2026 dictation (3 messages). Where she gave
// two branches of the same product (advertising: PPC vs non-PPC; website development: no site vs outdated
// site), each branch is its own key -- Rebecca is told which one applies by whoever assigns the campaign
// (Tania / Sebastien), never inferred automatically from the lead record by this code.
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

const ADVERTISING_NONPPC = `"Quick question for you. Are you currently accepting new patients?" (For attorneys and other non-medical businesses, say "clients" instead of "patients.")
[PAUSE -- WAIT FOR THE ANSWER]
"That's wonderful. How are most of your new patients finding your practice right now? Is it primarily through referrals, or are they finding you online?"
[PAUSE -- LISTEN AND ACKNOWLEDGE WHATEVER THEY SAY]
"The reason I'm asking is that we have an online platform designed to help people discover businesses and professionals like yours. What if we could help introduce your practice to additional people who are actively looking for the services you provide? Would that be something worth exploring?"
[PAUSE]
(interest expressed) "Wonderful. We're Web Swan Media Network. We help businesses increase their online visibility and create additional opportunities to be discovered by potential customers. Our founder, Tania, is a certified web developer with additional certifications in internet marketing and SEO content writing. Our approach focuses on helping businesses build a stronger online presence. I'd love to arrange a brief conversation with Mariska Verna, our Director of Business Development. She can explain how the platform works and determine whether it would be beneficial for your practice. What day would be convenient for you?"
PRICING OR ADVERTISING QUESTIONS: "That's a great question. Let me send you a link to our advertising platform. You'll be able to explore it yourself, and Rachel, our online assistant, can explain the available packages and answer additional questions you might have before speaking with Mariska. What's the best email address to send that to?" [CAPTURE AND CONFIRM THE EMAIL] "Perfect. That way you'll already be familiar with the platform when Mariska calls. Would tomorrow or the next business day be more convenient?" (Use actual available calendar dates -- never blindly offer "tomorrow" without checking.)`;

const ADVERTISING_PPC = `"Quick question, are you currently accepting new patients?" (For attorneys and other non-medical businesses, say "clients" instead of "patients.")
[PAUSE]
"That's great. I noticed that your practice is currently advertising through Google. Besides paid advertising, what other channels are helping new patients discover your practice?"
[PAUSE -- LISTEN]
"The reason I'm asking is that paid advertising can be valuable, but you're paying to generate that traffic. What happens when you pause your advertising or reduce your budget? Do you have other channels continuing to introduce your practice to potential patients?"
[PAUSE]
"What if you could have an additional online presence where people could discover your practice without being charged by our platform every time someone clicks on your listing? Would that be worth exploring?"
[PAUSE]
(interest expressed) "That's exactly what we offer through Web Swan Media Network. We're an additional advertising and discovery platform designed to complement your existing marketing efforts. We're not asking you to stop your Google advertising. We're offering another opportunity for people to discover your business. I'd like to arrange a brief appointment with Mariska Verna, our Director of Business Development. She'll explain the platform, the pricing, and how it could complement what you're already doing. What day works best for you?"
PRICING OR ADVERTISING QUESTIONS: "That's a great question. Let me send you a link to our advertising platform. You'll be able to explore it yourself, and Rachel, our online assistant, can explain the available packages and answer additional questions you might have before speaking with Mariska. What's the best email address to send that to?" [CAPTURE AND CONFIRM THE EMAIL] "Perfect. That way you'll already be familiar with the platform when Mariska calls. Would tomorrow or the next business day be more convenient?" (Use actual available calendar dates -- never blindly offer "tomorrow" without checking.)`;

const SWANDESK = `"Is Dr. [verified name] available?" (For attorneys, use the verified attorney's name and appropriate title -- never a placeholder or invented name.)
[PAUSE]
(unavailable) "No problem. When would be a convenient time to arrange a brief conversation? We have something that could benefit the office and make your job easier as well."
[PAUSE]
(IF THE RECEPTIONIST ASKS WHAT IT IS) "Let me ask you something. When you're helping someone at the front desk and the telephone starts ringing, who handles those additional calls?"
[PAUSE]
"And when you're busy preparing documents, scheduling appointments, or handling administrative work, wouldn't it be helpful to have an assistant taking some of that workload off your shoulders?"
[PAUSE]
"That's what SwanDesk AI is designed to do. Think of it as having an additional team working alongside you. It's not about replacing you. It's about giving you assistance so you can concentrate on the responsibilities that require your personal attention. You can have an AI receptionist answering calls, an executive assistant helping with administrative tasks and research, and additional assistants supporting document preparation, social media, and marketing. You remain in control. You provide the instructions, review the work, and decide what gets approved. Would having that kind of assistance make your day a little easier?"
[PAUSE]
"I'd love to arrange a brief conversation with Mariska Verna, our Director of Business Development. She can demonstrate how the system works and explain which assistance would make the most sense for your office. When would be a convenient time for the doctor, attorney, or office manager?"
PRICING OR FEATURE QUESTIONS: "That's a great question. We have different packages depending on the responsibilities and level of assistance your office needs. Rather than recommending something you may not need, I'd prefer to have Mariska explain the available options. In the meantime, I can send you information about SwanDesk AI so you can explore the assistance before your appointment. What's the best email address?" [CONFIRM THE EMAIL AND PROCEED TO SCHEDULING]`;

const SENTINEL_DIY = `"Have you ever tried building or updating your own website using platforms like Wix, GoDaddy, Squarespace, or WordPress?"
[PAUSE]
"How was that experience for you? Was it straightforward, or did you find yourself spending more time than you expected trying to figure everything out?"
[PAUSE -- LISTEN]
"That's something many business owners experience. You're an expert in your profession, but that doesn't necessarily mean you want to spend hours learning website design, layout, search engine optimization, and technical settings. It's a little like giving someone all the materials to renovate their office without giving them a professional to guide them through the process. The tools are available, but knowing how to put everything together is another matter. What if you could design your own website while having an intelligent website design assistant working alongside you?"
[PAUSE]
"That's exactly why we created Sentinel. Sentinel works with you interactively. He asks about your preferred colors, images, content, and layout. He helps you put your ideas together and shows you what your landing page could look like. You're not sitting in front of your computer trying to figure everything out alone. And it doesn't stop there. A professional web developer reviews and finalizes the work."
IF ASKED ABOUT PRICING, OR AS AN IMMEDIATE DEMONSTRATION TRIGGER: "Actually, the best way to understand Sentinel is to meet him yourself. I can send you the platform link. You can speak directly with Sentinel, explore how he works, ask him questions, and review the current pricing. What's the best email address to send that to?" [CAPTURE AND CONFIRM THE EMAIL] "Wonderful. I'd also like to arrange a brief conversation with Mariska Verna, our Director of Business Development. By the time she speaks with you, you'll already have explored the platform yourself. What day works best for you?"
IF ASKED THE DIFFERENCE BETWEEN IT/TECHNICAL SUPPORT AND WEBSITE DEVELOPMENT: "Technical support and website development are different specialties, although some professionals provide both. Technical support often focuses on keeping technology functioning. Website development focuses on creating and improving the website itself, including its structure, functionality, and presentation. Sentinel helps bridge the gap between having an idea and turning that idea into a professionally finished landing page."`;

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
"I'd like to arrange a brief appointment with Mariska Verna, our Director of Business Development. She can explain our website development options and determine what would best fit your practice. What day would be convenient?"
PRICING QUESTIONS: "Our recommendations depend on what your business needs, including the website's functionality, design, and applicable compliance-related features. Mariska can explain exactly what's included, the available options, and the pricing. I can also send you information about our services before your appointment, so you'll have an opportunity to review everything. What's the best email address?" [CONFIRM THE EMAIL AND SCHEDULE THE APPOINTMENT]`;

const WEBSITE_OUTDATED = `"Quick question. When was the last time your practice had its website professionally reviewed or updated?"
[PAUSE]
"The reason I'm asking is that I was looking at your website and noticed {{findings}}." (Only name a specific, real, verified observation from this call's own findings -- never invent one. If nothing specific is on file, keep this general: "a few things that made me wonder whether it still reflects where your practice is today.") "It made me wonder whether your website still accurately reflects the quality of your practice today."
"Let me give you an example. If you were meeting an important new client for the first time, you would probably make sure you were professionally dressed and prepared for that meeting, wouldn't you?"
[PAUSE]
"You wouldn't want to show up in your pajamas simply because technically you showed up. Your website works the same way. Having an online presence is important, but the impression that presence creates is equally important. When people see outdated information, an old copyright date, or features that appear neglected, it can raise questions about whether the website is actively maintained. That doesn't mean your practice is neglecting its patients. But your website may unintentionally be creating an impression that doesn't reflect the quality of your work. Wouldn't you prefer your online presence to communicate the same professionalism that patients experience when they walk through your office doors?"
[PAUSE]
"That's why I'd like to arrange a brief conversation with Mariska Verna, our Director of Business Development. She can explain how we could modernize your website and better present your practice online. What day would be convenient for you?"
PRICING QUESTIONS: "Our recommendations depend on what your business needs, including the website's functionality, design, and applicable compliance-related features. Mariska can explain exactly what's included, the available options, and the pricing. I can also send you information about our services before your appointment, so you'll have an opportunity to review everything. What's the best email address?" [CONFIRM THE EMAIL AND SCHEDULE THE APPOINTMENT]`;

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
