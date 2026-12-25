/**
 * #343 — which part of JYT this backend runs.
 *
 * `full` (default): JYT itself, everything on.
 * `store`: a partner's dedicated instance (deploy/tenant). It runs their shop
 *   (catalogue, orders, customers, payments, storefront, store credit,
 *   notifications). Making things through JYT (designs, production runs,
 *   makers, estimates, inventory orders, purchases, payouts, JYT billing, CRM,
 *   ads, visual flows…) stays on shared JYT and is switched OFF here.
 *
 * "Off" means the work does not run, not that the module is missing. Every
 * module stays registered on purpose: Medusa's `defineLink` throws
 * "Service X was not found" at boot when either side of a link is not
 * loaded, and 107 links tie the two halves together. A switched-off feature's
 * tables simply stay empty, and a kept screen that also reads one (an order
 * listing its production runs) gets an empty list rather than a crash.
 *
 * The profile is read on every call (not at import), so a test can flip it.
 */
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

export type InstanceProfile = "full" | "store"

export function instanceProfile(): InstanceProfile {
  return process.env.JYT_INSTANCE_PROFILE === "store" ? "store" : "full"
}

export function isStoreInstance(): boolean {
  return instanceProfile() === "store"
}

/**
 * Wrap a scheduled job or subscriber that belongs to the JYT network: on a
 * store instance it returns without doing anything. Neither Medusa loader can
 * skip a file (a job without a schedule throws; a subscriber without an event
 * is refused in production), so the switch sits in the handler.
 */
export function networkOnly<A extends unknown[], R>(
  handler: (...args: A) => R | Promise<R>
): (...args: A) => Promise<R | undefined> {
  const wrapped = async (...args: A): Promise<R | undefined> => {
    if (isStoreInstance()) return undefined
    return handler(...args)
  }
  Object.defineProperty(wrapped, "name", { value: handler.name })
  return wrapped
}

/**
 * Route folders that belong to the JYT network. On a store instance a request
 * under one answers 404 "not part of this store". Matched by whole path
 * segment: `/partners/designs` and `/partners/designs/x`, never
 * `/partners/designs-foo`.
 */
export const NETWORK_PARTNER_ROUTES = [
  "album-review-links",
  "album-reviews",
  "assigned-tasks",
  "billing",
  "capabilities",
  "credits",
  "design-previews",
  "designer-invites",
  "designs",
  "discover",
  "dropship-makers",
  "dropship-shipments",
  "enquiries",
  "estimate-jobs",
  "incoming-deliveries",
  "incoming-materials",
  "inquiries",
  "inventory-orders",
  "maker-products",
  "makers",
  "payment-submissions",
  "people",
  "person-types",
  "persontypes",
  "production-runs",
  "purchase-bills",
  "purchases",
  "quotes",
  "recipes",
  "subscription",
  "tasks",
] as const

export const NETWORK_ADMIN_ROUTES = [
  "ad-planning",
  "ads",
  "agreement-responses",
  "agreements",
  "cap-tables",
  "capabilities",
  "carrier-rate-cards",
  "census",
  "companies",
  "company-expenses",
  "convertibles",
  "crm",
  "deployment-accounts",
  "design-preview-links",
  "design-work-orders",
  "designs",
  "dye-jobs",
  "energy-rates",
  "estimate-jobs",
  "funding-rounds",
  "google-merchant",
  "hang-tag-settings",
  "inbound-emails",
  "inventory-orders",
  "inventory-transfers",
  "investors",
  "marketing",
  "material-earmarks",
  "messaging",
  "messages",
  "meta-ads",
  "partner-plans",
  "partner-subscriptions",
  "payment-submissions",
  "payment_reports",
  "people",
  "person-properties",
  "persons",
  "persontypes",
  "pinterest",
  "platform-cost-config",
  "production-run-policy",
  "production-runs",
  "publishing-campaigns",
  "purchase-bill-materials",
  "purchase-bills",
  "quote-briefs",
  "quote-enquiries",
  "quotes",
  "raw-material-groups",
  "stakes",
  "task-templates",
  "tasks",
  "visual-flows",
  "work-notes",
] as const

const NETWORK_ROOTS: Record<string, ReadonlySet<string>> = {
  partners: new Set(NETWORK_PARTNER_ROUTES),
  admin: new Set(NETWORK_ADMIN_ROUTES),
}

/** `/partners/designs/abc?x=1` → true. Pure; ignores the profile. */
export function isNetworkRoute(path: string): boolean {
  const [root, folder] = path.split("?")[0].split("/").filter(Boolean)
  return !!folder && !!NETWORK_ROOTS[root]?.has(folder)
}

export const NOT_ON_THIS_STORE =
  "This is not part of this store. It runs on JYT, through your JYT account."

/** Global middleware for `/partners*` and `/admin*`. */
export function storeInstanceRouteGuard(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction
) {
  if (isStoreInstance() && isNetworkRoute(req.originalUrl || req.url)) {
    res.status(404).json({ type: "not_found", message: NOT_ON_THIS_STORE })
    return
  }
  next()
}

/**
 * #3063 experiment: the middleware list a store instance registers. Entries
 * for the JYT network's routes are dropped (their routes answer 404 here
 * anyway), except the guard itself. JYT gets the list unchanged.
 */
export function middlewaresForThisInstance<T extends { matcher?: unknown; middlewares?: unknown }>(
  routes: T[]
): T[] {
  if (!isStoreInstance()) return routes
  return routes.filter((route) => {
    if (typeof route.matcher !== "string") return true
    if (!isNetworkRoute(route.matcher)) return true
    return false
  })
}
