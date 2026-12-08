# webswan-dagigoia-task -- rules for working in this repo

## EVERY PUSH TO THIS REPO COSTS TANIA REAL MONEY. READ THIS FIRST.

This repo is linked to the Netlify project **webswan-billing**, and Netlify bills her plan in
**credits, charged per production deploy -- a flat ~15 credits (about $0.15) per deploy, no
matter how small the change or how fast the build runs.**

Her Pro plan includes 3,000 credits/month = about **200 deploys a month, 6-7 a day.**

### What actually happened (measured Dec 1 2026, billing period Nov 6 - Dec 5)

| Credit use this period            | Amount          | Share  |
|-----------------------------------|-----------------|--------|
| Production deploys (530)          | 7,950 credits   | 96.8%  |
| Compute (all functions)           | 215.2 credits   | 2.6%   |
| Bandwidth                         | 30.4 credits    | 0.4%   |
| Web requests (98,323 of them)     | 19.7 credits    | 0.2%   |
| AI inference                      | 0 credits       | 0%     |
| TOTAL                             | 8,215 credits   | (allowance: 3,000) |

Builds by project: **webswan-billing 489**, webswan-lead-prospector 64, swandesk-ai 25.
Average build time was **18 seconds** -- this was never about slow builds or heavy functions.
It was purely the NUMBER of separate deploys.

Source: **558 commits in 25 days** (375 authored by Claude sessions), pushed roughly one push
per commit -- about 20 deploys a day. She had to buy $10 credit packs on Nov 2, 9, 9, 14, 18,
20 and 25 to keep up.

### The rules -- follow these without being asked

1. **Batch your work into ONE commit and ONE push per session.** Do not commit-and-push after
   each individual edit. Make every change, verify it, then commit once and push once. Ten
   small pushes cost her $1.50; the same ten changes in one push cost $0.15.

2. **Before pushing, ask whether Netlify actually needs this deploy.** A deploy is only needed
   when the push changes something Netlify serves or runs: `netlify/`, `netlify.toml`,
   `package.json`, `package-lock.json`, `voice-studio/`, `team/`. The `ignore` rule in
   netlify.toml already skips builds for anything else -- keep it that way, never widen it.

3. **WorkPilot (the `Daily-task` repo) is on GitHub Pages, not Netlify -- its pushes are free.**
   Push that one as often as you like. This cost rule is only about THIS repo and the other two
   Netlify-linked ones (webswan-lead-prospector, swandesk-ai).

4. **Never add a scheduled Netlify function, or shorten an existing cron, without telling her
   the per-week invocation cost first.** For reference, all her scheduled jobs combined came to
   215 credits (2.6%) -- cheap next to deploys, but it still adds up.

5. If she asks why Netlify is expensive, the answer is almost always **deploy count** -- not
   traffic, not functions, not bandwidth. Check
   app.netlify.com/teams/thewebswann/billing/usage -> "Builds by project" before theorising.

## Before you push: verify the ground truth, not your assumption

A push that has to be redone costs her twice. Every one of these cost a wasted deploy or a wasted
hour on Dec 1 2026, and all four were avoidable by checking something first:

1. **Confirm the local repo is actually in sync with origin BEFORE editing a file.**
   `git fetch origin main && git log --oneline origin/main -1` and compare to HEAD. The local
   `webswan-lead-prospector` folder had silently diverged from GitHub (an old zip had been extracted
   over it), so a careful patch was written against a stale file, failed to push three times, and had
   to be thrown away and redone against the real code. Check first; it takes one command.

2. **Diff against the right baseline.** An audit comparing the working file to `origin/main` proves
   nothing when the work is already pushed -- it compares the file to itself and reports a clean bill.
   Use the commit *before* the change (`git rev-parse <first-commit-of-the-session>^`), and sanity-check
   the baseline actually lacks the new code before trusting the result.

3. **Do not write verification regexes through nested shell quoting.** Two tests reported false FAILs
   on correct code because `\"` was mangled passing through bash into `node -e`. Put the test in a
   file and run the file, or grep the source directly.

4. **Check the real measurement before theorising about cost.** Hours went into a polling fix worth
   ~20 credits while the actual bill was 7,950 credits of deploys. The billing page answers this in
   30 seconds -- read it first.

A failing check is information, not an inconvenience. Investigate it and find out whether the code or
the test is wrong; never explain away a red result to get to a push.

## Repo layout (what lives where)

- `netlify/functions/*.mjs` -- the API plus every scheduled job. A `schedule` inside
  `export const config` is a cron in **UTC**.
- `netlify/lib/dialer-plan.mjs` -- who may place an outbound call, and when. `DIALER_OFF` is the
  permanent, unconditional off list (currently Alek, Monica, Sebastien, George (retired Dec 7 2026),
  rachelout (outbound follow-ups moved to Rebecca)), checked before every other rule. Rebecca is
  deliberately NOT on it: she is Tania's on-demand floating outbound caller and appointment setter
  (for Tania and Jonathan) -- always human-triggered with a campaign or a free-form brief, never on
  the campaign dialer. Rachel (`rachel`) is inbound-only plus missed-call returns -- not dialer calls. `DIALER_PLAN` is a dated
  campaign; `STANDING_PLAN` is the Tue/Wed/Thu fallback once a dated plan lapses.
- `netlify/lib/team.mjs` -- `AGENTS`, each agent's system prompt (the "brains").
- `voice-studio/`, `team/` -- the pages Netlify serves.

## Dialer safety

`alek-callbacks.mjs` carries **Jonathan's booked compliance callbacks and Jenna's**, not just
Alek's. Never disable that function's schedule to silence Alek -- gate the caller in
`dialer-plan.mjs` instead, or her booked revenue calls go down with it.
