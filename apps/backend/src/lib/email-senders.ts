/**
 * Sender addresses for the emails WE send (2026-12-09: the founder moved our
 * outgoing updates to the `updates.jaalyantra.com` subdomain).
 *
 * ⚠️ A sender must be on a domain VERIFIED with the email provider (Resend for
 * the `email` channel), or every send 403s — `jyt.com` did exactly that
 * (see seed-visual-flow-lifecycle-email-templates.ts). `UPDATES_FROM_EMAIL`
 * lets the deployment fall back without a code change.
 */
export const UPDATES_FROM_EMAIL =
  process.env.UPDATES_FROM_EMAIL || "updates@updates.jaalyantra.com"
