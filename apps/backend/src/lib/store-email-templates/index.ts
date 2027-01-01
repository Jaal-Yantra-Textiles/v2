import { createHash } from "node:crypto"

import { STORE_EMAIL_TEMPLATES, type StoreEmailTemplate } from "./templates"

export { STORE_EMAIL_TEMPLATES, type StoreEmailTemplate } from "./templates"
export { storeEmailBranding, buildStoreEmailBranding, type StoreEmailBranding } from "./branding"

/**
 * A dedicated store's own email set (#343). It ships in the backend image and
 * is installed on a store instance by `installStoreEmailTemplates`.
 *
 * Kept as a folder in the backend, not a workspace package: the templates
 * lean on the backend's Handlebars helpers and send path, and a new workspace
 * package would need its own build step and a change to the Docker image's
 * `pnpm deploy` injection for no gain.
 *
 * Bump STORE_EMAIL_TEMPLATES_VERSION whenever a template's text changes, so a
 * store can see which of its rows are older than the set it runs.
 */
export const STORE_EMAIL_TEMPLATES_VERSION = 1
export const STORE_EMAIL_TEMPLATES_SOURCE = "store-email-templates"

export const STORE_EMAIL_TEMPLATE_KEYS: readonly string[] = STORE_EMAIL_TEMPLATES.map((t) => t.template_key)

/**
 * Every other email key the code sends, and why a store does not get it.
 * The guard test fails when a new key appears in neither list: decide which
 * side it is on before it ships.
 */
export const NOT_IN_STORE_SET: Readonly<Record<string, string>> = {
  // JYT network: their sender is switched off on a store instance
  // (`networkOnly` job/subscriber, or a route a store does not serve).
  "buying-request-deposit-refund-requested": "buying requests live on JYT",
  "buying-request-deposit-refunded": "buying requests live on JYT",
  "buying-request-received": "buying requests live on JYT",
  "cart-abandoned": "sent by a visual flow; visual flows run only on JYT",
  "customer-created": "nothing sends it today, on JYT or a store",
  "delivery-claim-filed": "to staff, written in code (not a template row)",
  "design-assigned": "design work runs on JYT",
  "design-assigned-returning": "design work runs on JYT",
  "design-inventory-linked": "design work runs on JYT",
  "design-materials-delivered": "design work runs on JYT",
  "design-order-cancelled": "design orders are made through JYT's design routes",
  "design-order-changed": "design orders are made through JYT's design routes",
  "design-order-created": "design orders are made through JYT's design routes",
  "design-order-deposit-received": "design orders are made through JYT's design routes",
  "design-order-last-call": "design orders are made through JYT's design routes",
  "design-order-payment-expired": "its job is JYT-only",
  "design-order-reminder": "design orders are made through JYT's design routes",
  "design-production-completed": "production runs live on JYT",
  "design-production-started": "production runs live on JYT",
  "designer-invite": "JYT partner portal",
  "order-dropship-preparing": "dropship from a JYT maker; written in code",
  "partner-dropship-new-order": "to a JYT dropship maker; its subscriber is JYT-only",
  "partner-dropship-order-cancelled": "to a JYT dropship maker; its subscriber is JYT-only",
  "price-ask-reply": "JYT answers price asks itself",
  "production-story": "JYT design stories",
  "quote-revoked": "JYT quotes",
  "sample-next-steps": "JYT samples; job is JYT-only",
  "win-back": "JYT marketing job",
  // JYT's own mail: to JYT staff, partners, investors or subscribers.
  "admin-ui": "in-app admin feed, not an email",
  "blog-subscriber": "JYT blog",
  "form-verification": "JYT forms",
  "investor-agreement": "JYT investors",
  "investor-created-from-admin": "JYT investors",
  "investor-referral-friend": "JYT investors",
  "investor-referral-team": "JYT investors",
  "investor-update": "JYT investors",
  "marketing-ideas-email": "JYT marketing",
  "order-approval-decided": "to JYT's order desk",
  "partner-better-price": "JYT asks a partner about a quote",
  "partner-created-from-admin": "JYT partner onboarding",
  "partner-email-verification": "JYT partner onboarding",
  "partner-enquiry-invite": "JYT partner portal",
  "partner-estimate-answered": "JYT makers and producers",
  "partner-estimate-cancelled": "JYT makers and producers",
  "partner-sample-fault": "JYT makers and producers",
  "partner-sample-fault-decided": "JYT makers and producers",
  "partner-material-answered": "JYT makers and producers",
  "material-ask-to-jyt": "to JYT staff, written in code (not a template row)",
  "partner-estimate-request": "JYT makers and producers",
  "partner-inventory-order": "JYT orders materials from a partner",
  "partner-monthly-bill": "JYT bills partners",
  "partner-plan-renewal-reminder": "JYT partner plans",
  "partner-producer-nudge": "JYT reminders to producers",
  "partner-sample-decided": "JYT makers and producers",
  "partner-parcel-news": "JYT makers and producers",
  "partner-storefront-digest": "JYT partner digest",
  "partner-task-assigned": "JYT partner tasks",
  "partner-terms-update": "JYT partner terms",
  "price-ask-staff": "to JYT staff",
  "region-request-admin": "to JYT staff",
  "tour-itinerary-confirmation": "JYT studio visits",
  "visual-flow-failure": "JYT visual flows",
  "visual-flow-notification": "JYT visual flows",
}

/** PURE — a short fingerprint of what a template says, to tell an edited row from an untouched one. */
export function storeTemplateHash(t: { subject?: string | null; html_content?: string | null; from?: string | null }): string {
  return createHash("sha256")
    .update(`${t.subject ?? ""}\u0000${t.html_content ?? ""}\u0000${t.from ?? ""}`)
    .digest("hex")
    .slice(0, 32)
}

/** The row to create for one template of the set. */
export function storeTemplateRow(t: StoreEmailTemplate, now: Date = new Date()) {
  const row = {
    name: t.name,
    description: t.description,
    template_key: t.template_key,
    subject: t.subject,
    html_content: t.html_content,
    // Empty: the provider sends from the instance's own address.
    from: "",
    template_type: t.template_type,
    locale: "en",
    is_active: true,
  }
  return {
    ...row,
    metadata: {
      source: STORE_EMAIL_TEMPLATES_SOURCE,
      version: STORE_EMAIL_TEMPLATES_VERSION,
      content_hash: storeTemplateHash(row),
      audience: t.audience,
      installed_at: now.toISOString(),
    },
  }
}
