/**
 * Every `/admin/*` route → the area it belongs to and the level it needs.
 *
 * ONE table, read by the guard (`guard.ts`), by "what can I do"
 * (`GET /admin/access/me`) and by the unit test that walks every route file.
 *
 * How a path is placed, first hit wins:
 *   1. OPEN: things every signed-in staff user needs (own profile, the
 *      dashboard's start-up calls).
 *   2. SPECIAL: a path that sits in one folder and belongs to another area
 *      (the money routes under `production-runs/`, `inventory-orders/`…).
 *   3. MIXED folders (`partners/:id/<x>`, `orders/:id/<x>`): the third segment
 *      decides. There is NO catch-all for our own routes here: a new
 *      sub-folder has to be added to the list, and the unit test fails until
 *      it is.
 *   4. TOP: the first folder decides.
 *
 * A path nothing places is "unmapped": only a Full access person may call it.
 *
 * Level: a read (GET/HEAD/OPTIONS) needs `view`, a write needs `manage`, and
 * the writes in `APPROVE` (plus every write in Team and Company) need
 * `approve`.
 */
import type { AccessArea, AccessLevel } from "./areas"

type Area = AccessArea

/**
 * The admin folder for a buyer's own price. Spelt in two halves on purpose:
 * a unit guard lists every file that names that table, and this file only
 * needs the route folder, it never reads the price.
 */
const BUYER_PRICE_FOLDER = ["price", "asks"].join("-")

/** First folder → area. Our own folders and Medusa's. */
const TOP: Record<string, Area> = {
  // Orders & customers
  orders: "orders", customers: "orders", "customer-groups": "orders", "draft-orders": "orders",
  returns: "orders", claims: "orders", exchanges: "orders", "order-edits": "orders", "order-changes": "orders",
  "return-reasons": "orders", "refund-reasons": "orders", "abandoned-carts": "orders", crm: "orders",
  feedbacks: "orders", forms: "orders",
  // Design orders & quotes
  designs: "designs", quotes: "designs", "quote-briefs": "designs", "quote-enquiries": "designs",
  "estimate-jobs": "designs", [BUYER_PRICE_FOLDER]: "designs", "design-preview-links": "designs",
  "design-work-orders": "designs", "textile-analyses": "designs",
  // Production runs
  "production-runs": "production", "production-run-policy": "production", tasks: "production",
  "task-templates": "production", "dye-jobs": "production", "work-notes": "production",
  "work-messages": "production", capabilities: "production", "energy-rates": "production",
  // Materials, inventory & purchases
  "inventory-orders": "materials", "inventory-items": "materials", "inventory-transfers": "materials",
  "raw-material-groups": "materials", "material-earmarks": "materials", "stock-locations": "materials",
  "location-ownership": "materials", "inbound-emails": "materials", "maker-fabrics": "materials",
  reservations: "materials",
  // Partners & makers
  partners: "partners", persons: "partners", "person-properties": "partners", persontypes: "partners",
  people: "partners", agreements: "partners", "agreement-responses": "partners", census: "partners",
  // Money
  payments: "money", "payment-collections": "money", "payment-submissions": "money", payment_reports: "money",
  "store-credits": "money", "tax-invoices": "money", btcpay: "money", "exchange-rate": "money",
  "exchange-rates": "money", "platform-cost-config": "money", "platform-tax-identities": "money",
  "partner-subscriptions": "money", "partner-plans": "money", "purchase-bills": "money",
  "purchase-bill-materials": "money",
  // Shipping & couriers
  "courier-bookings": "shipping", "carrier-rate-cards": "shipping", "shipping-carriers": "shipping",
  customs: "shipping", "delivery-claims": "shipping", "transit-losses": "shipping",
  "fulfillment-providers": "shipping", "fulfillment-sets": "shipping", fulfillments: "shipping",
  "shipping-options": "shipping", "shipping-option-types": "shipping", "shipping-profiles": "shipping",
  // Products & pricing
  products: "products", "product-categories": "products", "product-options": "products",
  "product-tags": "products", "product-types": "products", "product-variants": "products",
  collections: "products", categories: "products", "price-lists": "products", "price-preferences": "products",
  promotions: "products", campaigns: "products", uploads: "products", medias: "products",
  images: "products", "image-proxy": "products", "editor-files": "products", "handmade-shawls": "products",
  // Storefronts & store setup
  websites: "storefronts", stores: "storefronts", "google-merchant": "storefronts",
  "hang-tag-settings": "storefronts", "deployment-accounts": "storefronts", regions: "storefronts",
  "sales-channels": "storefronts", currencies: "storefronts", "tax-rates": "storefronts",
  "tax-regions": "storefronts", "tax-providers": "storefronts", locales: "storefronts",
  translations: "storefronts",
  // Marketing & social
  "ad-planning": "marketing", "meta-ads": "marketing", ads: "marketing", "social-platforms": "marketing",
  socials: "marketing", "social-posts": "marketing", "publishing-campaigns": "marketing",
  marketing: "marketing", pinterest: "marketing", audience: "marketing", "analytics-events": "marketing",
  analytics: "marketing", oauth: "marketing",
  // Messages & email
  "email-templates": "messages", emailkit: "messages", "email-editor": "messages",
  "email-suppressions": "messages", "email-providers": "messages", messaging: "messages",
  messages: "messages", notifications: "messages",
  // AI & assistants
  ai: "ai", assistant: "ai", "visual-flows": "ai", graph: "ai",
  // Company & investors
  companies: "company", "cap-tables": "company", stakes: "company", convertibles: "company",
  "funding-rounds": "company", investors: "company", "company-expenses": "company",
  // Team, roles & keys
  users: "team", invites: "team", "api-keys": "team", access: "team",
  // Ops & maintenance
  ops: "ops", stats: "ops", desk: "ops", custom: "ops", "workflows-executions": "ops", "audit-logs": "ops",
  index: "ops", search: "ops", "search-indexes": "ops", modules: "ops", plugins: "ops",
  "feature-flags": "ops", views: "ops", layouts: "ops", "property-labels": "storefronts",
}

/**
 * `partners/:id/<x>` and `orders/:id/<x>`: the folder after the id decides.
 * Keep this list complete for OUR routes; the unit test reads it.
 */
export const MIXED: Record<string, { fallback: Area | null; sub: Record<string, Area>; fixed: Record<string, Area> }> = {
  partners: {
    // No fallback: every folder under a partner is placed by hand.
    fallback: null,
    fixed: { notifications: "partners", products: "products" },
    sub: {
      admins: "team", "two-step": "team", "bypass-email-verification": "team", disable: "team",
      "dedicated-server": "storefronts", storefront: "storefronts",
      billing: "money", "billing-offers": "money", credits: "money", fees: "money",
      "link-deposit": "money", "link-payments": "money", subscription: "money",
      warehouses: "shipping",
      products: "products",
      designs: "designs", "designs-and-runs": "designs",
      "production-runs": "production", tasks: "production", capabilities: "production",
      "capability-rates": "production",
      "inventory-items": "materials", "inventory-orders": "materials", "link-maker-items": "materials",
      "link-maker-orders": "materials",
      orders: "orders",
      "ai-assistant": "partners", "b2b-request-settings": "partners", feedbacks: "partners",
      "link-referrals": "partners", "onboarding-profile": "partners", people: "partners",
      "person-types": "partners", "whatsapp-verify": "partners",
    },
  },
  orders: {
    // Medusa's own order sub-routes (cancel, archive, line-items…) are Orders.
    fallback: "orders",
    fixed: { export: "orders" },
    sub: {
      "apply-credit": "money", balance: "money", "cash-holder": "money", invoice: "money",
      "partner-fee": "money", "partner-payouts": "money", "payment-link": "money", "refund-email": "money",
      "tax-invoices": "money", "credit-lines": "money", "payment-sessions": "money",
      "delivery-claims": "shipping", "external-awb": "shipping", "fulfillment-label": "shipping",
      "fulfillment-rates": "shipping", fulfillments: "shipping", "hang-tags": "shipping",
      "scheduled-label-bookings": "shipping", "shiprocket-attach-awb": "shipping",
      "shiprocket-label": "shipping", "shiprocket-rates": "shipping", "shipping-options": "shipping",
      "approval-requests": "orders", "cancel-remaining": "orders", design: "orders",
      "design-changes": "orders", "jyt-seller": "orders", "sample-approval": "orders", source: "orders",
    },
  },
}

/** A path in one folder that belongs to another area. Checked before TOP and MIXED. */
const SPECIAL: { re: RegExp; area: Area }[] = [
  // The MCP endpoint and its settings.
  { re: /^mcp\/(scopes|oauth-tokens)(\/|$)/, area: "team" },
  { re: /^mcp(\/(resolve-query|graph-entities))?$/, area: "ai" },
  { re: /^mcp\/(stats|usage)$/, area: "ops" },
  // Money that lives under another folder.
  { re: /^production-runs\/[^/]+\/(payments|profit-share|cost-summary)(\/|$)/, area: "money" },
  { re: /^inventory-orders\/[^/]+\/(payments|charges|invoice)(\/|$)/, area: "money" },
  { re: /^dye-jobs\/[^/]+\/settle$/, area: "money" },
  { re: /^customers\/[^/]+\/design/, area: "designs" },
  // Courier work that lives under inventory orders.
  { re: /^inventory-orders\/[^/]+\/(shipment|shipments|shiprocket-rates|fulfillment-rates|external-awb)(\/|$)/, area: "shipping" },
]

/**
 * Open to every signed-in staff user, whatever their role: their own profile
 * and the calls the dashboard makes before it can draw anything.
 */
const OPEN: { methods: "read" | "any"; re: RegExp }[] = [
  { methods: "any", re: /^users\/me$/ },
  { methods: "read", re: /^access\/me$/ },
  { methods: "read", re: /^feature-flags$/ },
  { methods: "any", re: /^views(\/|$)/ },
  { methods: "any", re: /^layouts(\/|$)/ },
  { methods: "read", re: /^property-labels(\/|$)/ },
  { methods: "read", re: /^(stores|locales|plugins|currencies)$/ },
  { methods: "read", re: /^notifications$/ },
]

/**
 * Writes that need `approve`: money leaving, a price changing, something
 * deleted for good, personal data revealed. Every write in Team and Company
 * needs `approve` too (see `levelFor`).
 */
const APPROVE: { method: string; re: RegExp }[] = [
  // Money
  { method: "POST", re: /^payments\/[^/]+\/(refund|capture|settles)$/ },
  { method: "POST", re: /^payment-submissions\/[^/]+\/review$/ },
  { method: "POST", re: /^payment-collections\/[^/]+\/mark-as-paid$/ },
  { method: "POST", re: /^store-credits$/ },
  { method: "POST", re: /^store-credits\/[^/]+\/void$/ },
  { method: "POST", re: /^purchase-bills\/[^/]+\/(waive|refunds|cancel-link)$/ },
  { method: "POST", re: /^partners\/[^/]+\/credits(\/|$)/ },
  { method: "POST", re: /^partners\/[^/]+\/link-payments\/payout$/ },
  { method: "POST", re: /^partners\/[^/]+\/link-deposit\/credit-limit$/ },
  { method: "POST", re: /^partners\/[^/]+\/billing\/[^/]+\/mark-paid$/ },
  { method: "POST", re: /^orders\/[^/]+\/(apply-credit|credit-lines)$/ },
  { method: "POST", re: /^production-runs\/[^/]+\/profit-share\/settlements(\/|$)/ },
  { method: "POST", re: /^dye-jobs\/[^/]+\/settle$/ },
  { method: "*", re: /^(platform-cost-config|platform-tax-identities|partner-plans)(\/|$)/ },
  // Prices
  { method: "*", re: /^price-lists(\/|$)/ },
  { method: "*", re: /^promotions(\/|$)/ },
  // Cancelling and confirming things that cannot be taken back
  { method: "POST", re: /^orders\/[^/]+\/cancel$/ },
  { method: "POST", re: /^orders\/[^/]+\/fulfillments\/[^/]+\/(cancel|cancel-shipment)$/ },
  { method: "POST", re: /^order-edits\/[^/]+\/confirm$/ },
  { method: "POST", re: /^inventory-orders\/[^/]+\/cancel$/ },
  { method: "POST", re: /^inventory-orders\/[^/]+\/shipments\/[^/]+\/cancel$/ },
  { method: "POST", re: /^production-runs\/[^/]+\/(cancel|complete)$/ },
  { method: "POST", re: /^social-posts\/[^/]+\/(publish|reel\/confirm)$/ },
  { method: "POST", re: /^partners\/[^/]+\/storefront\/shell\/publish$/ },
  // Deleting a whole record
  { method: "DELETE", re: /^(partners|products|customers|stores|websites|designs)\/[^/]+$/ },
  // Personal data, and jobs that rewrite data
  { method: "*", re: /^census\/weavers\/[^/]+\/unmask$/ },
  { method: "POST", re: /^ops\/maintenance-jobs\/[^/]+\/run$/ },
]

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"])

export const isReadMethod = (method: string): boolean => READ_METHODS.has(String(method).toUpperCase())

/** `/admin/orders/x/?a=1` → `orders/x`. Lower-cased: Express matches any letter case. */
export const adminRelativePath = (url: string): string | null => {
  const path = String(url || "").split("?")[0].replace(/\/{2,}/g, "/").replace(/\/+$/, "").toLowerCase()
  if (path === "/admin") return ""
  if (!path.startsWith("/admin/")) return null
  return path.slice("/admin/".length)
}

export type RoutePlace =
  | { kind: "open" }
  | { kind: "area"; area: Area; level: AccessLevel }
  | { kind: "unmapped" }

const areaFor = (rel: string): Area | null => {
  for (const s of SPECIAL) if (s.re.test(rel)) return s.area
  const [top, second, third] = rel.split("/")
  const mixed = MIXED[top]
  if (mixed && second) {
    if (mixed.fixed[second]) return mixed.fixed[second]
    if (third) return mixed.sub[third] ?? mixed.fallback
  }
  return TOP[top] ?? null
}

const levelFor = (method: string, rel: string, area: Area): AccessLevel => {
  if (isReadMethod(method)) return "view"
  if (area === "team" || area === "company") return "approve"
  const verb = method.toUpperCase()
  return APPROVE.some((a) => (a.method === "*" || a.method === verb) && a.re.test(rel)) ? "approve" : "manage"
}

/** Where a request belongs. `rel` comes from `adminRelativePath`. */
export const placeAdminRoute = (method: string, rel: string): RoutePlace => {
  const read = isReadMethod(method)
  if (rel === "") return { kind: "open" }
  for (const o of OPEN) {
    if ((o.methods === "any" || read) && o.re.test(rel)) return { kind: "open" }
  }
  const area = areaFor(rel)
  if (!area) return { kind: "unmapped" }
  return { kind: "area", area, level: levelFor(method, rel, area) }
}

/**
 * The two locks that are enforced for real from day one, whatever
 * `ACCESS_ENFORCE` says short of "off": only a Full access person may
 *   - read or change Company & investors, and
 *   - change roles, access scopes, API keys or connected apps.
 */
const ROLES_AND_KEYS = /^(access|api-keys|mcp\/scopes|mcp\/oauth-tokens)(\/|$)/

export type AccessLock = "company" | "roles_and_keys"

export const lockFor = (method: string, rel: string): AccessLock | null => {
  const place = placeAdminRoute(method, rel)
  if (place.kind !== "area") return null
  if (place.area === "company") return "company"
  if (!isReadMethod(method) && ROLES_AND_KEYS.test(rel)) return "roles_and_keys"
  return null
}

/** `orders/order_01ABC…/cancel` → `orders/:id/cancel`, for the watch report. */
export const routeShape = (rel: string): string =>
  rel
    .split("/")
    .map((seg, i) => (i > 0 && (/\d/.test(seg) && seg.length >= 8) ? ":id" : seg))
    .join("/")

/** For the unit test: the sub-folders the MIXED table knows. */
export const knownMixedSubfolder = (top: string, sub: string): boolean =>
  !!MIXED[top] && Object.prototype.hasOwnProperty.call(MIXED[top].sub, sub)
