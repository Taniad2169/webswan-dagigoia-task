// Shared between diy-admin.mjs (the "stuck builds" list) and sentinel-builder.mjs's purge call --
// one place for "how far along is this DIY build" so the two can't drift out of sync.
// Tania, Dec 3 2026: "if they do start at 50% and above let's keep the information, if they already
// went 50% on any diy" -- a build that got at least halfway is worth keeping even past the normal
// 90-day cutoff, whether or not a phone/email was ever given.
export function sessionProgress(f) {
  const fields = f || {};
  const steps = [!!fields.businessName, !!fields.color, !!fields.graphicsChoice, !!(fields.phone || fields.email), !!fields.deliveryChoice];
  const done = steps.filter(Boolean).length;
  return Math.round((done / steps.length) * 100);
}
