/**
 * Which backend answers a partner call when the partner has a dedicated
 * instance (JYT #343). Pure: no storage, no network.
 *
 * The partner's SHOP (catalogue, orders, customers, store settings) lives on
 * their instance; the JYT NETWORK (makers, designs, runs, fabric, payouts,
 * billing, messages) stays on JYT. Anything not listed as shop stays on JYT,
 * so a route added later is never sent to an instance by accident.
 *
 * The instance itself refuses the network list (backend
 * `NETWORK_PARTNER_ROUTES`, lib/instance-profile.ts); this list is the other
 * side of that line.
 */

export const SHOP_PARTNER_ROUTES = new Set([
  "api-keys",
  "campaigns",
  "claims",
  "coupon-settings",
  "currencies",
  "customer-groups",
  "customers",
  // #343 — the "Dedicated server" settings status is the instance's to tell.
  "dedicated",
  "draft-orders",
  // Settings → Emails: a dedicated store words its own emails.
  "email-templates",
  "exchanges",
  "fulfillment-providers",
  "fulfillments",
  "inventory-items",
  "option-palettes",
  "order-edits",
  "orders",
  "payment-collections",
  "payment-config",
  "payment-providers",
  "payments",
  "price-lists",
  "price-preferences",
  "product-categories",
  "product-collections",
  "product-tags",
  "product-types",
  "product-variants",
  "products",
  "promotions",
  // #343 — a dedicated instance keeps the partner's own provider rows.
  "providers",
  "refund-reasons",
  "reservations",
  "return-reasons",
  "returns",
  "shipping-carriers",
  "shipping-option-types",
  "shipping-profiles",
  "store-credit-settings",
  "store-credits",
  "storefront",
  "stores",
  "tax-providers",
  "tax-rates",
  "warehouses",
])

/**
 * - `jyt`: JYT only.
 * - `instance`: the partner's instance only.
 * - `instance-then-jyt`: one order by id. Shop orders are on the instance;
 *   a JYT work order (design / fabric order) is not, so a 404 there is
 *   asked of JYT. A 404 changes nothing, so this is safe for writes too.
 * - `both`: an orders list that holds shop sales: asked of both, merged.
 */
export type Route = "jyt" | "instance" | "instance-then-jyt" | "both"

/**
 * Kinds of the orders list that hold the shop's own sales. They are asked of
 * BOTH backends: new sales are on the instance, while the sales from before
 * the move stay on JYT as history (founder, 2026-12-24).
 */
const SHOP_ORDER_KINDS = new Set(["retail", "all"])

export const pathOf = (input: string | URL): { path: string; search: URLSearchParams } => {
  const raw = typeof input === "string" ? input : input.toString()
  const url = new URL(raw, "http://local")
  return { path: url.pathname.replace(/\/+$/, "") || "/", search: url.searchParams }
}

export function routeFor(
  input: string | URL,
  query?: Record<string, unknown> | null
): Route {
  const { path, search } = pathOf(input)
  const parts = path.split("/")
  // ["", "partners", "<folder>", ...]
  if (parts[1] !== "partners" || !parts[2]) return "jyt"
  const folder = parts[2]
  if (!SHOP_PARTNER_ROUTES.has(folder)) return "jyt"

  if (folder !== "orders") return "instance"

  if (parts.length === 3) {
    const kindRaw = query?.kind ?? search.get("kind") ?? undefined
    const kind = typeof kindRaw === "string" ? kindRaw : undefined
    if (!kind || SHOP_ORDER_KINDS.has(kind)) return "both"
    return "jyt"
  }
  // One order (or one order change) by id: on the instance unless it is a
  // sale from before the move or a JYT work order.
  return "instance-then-jyt"
}

type OrderList = {
  orders?: any[]
  count?: number
  offset?: number
  limit?: number
  [k: string]: unknown
}

/**
 * The one Orders list, from both backends. Each side was asked for its first
 * `offset + limit` rows; the merged page is cut from their union, newest
 * first, and `count` is the sum. A side that failed counts as empty.
 */
export function mergeOrderLists(
  shop: OrderList | null,
  network: OrderList | null,
  offset: number,
  limit: number
): OrderList {
  const rows = [...(shop?.orders ?? []), ...(network?.orders ?? [])]
  const at = (r: any) => {
    const t = Date.parse(r?.created_at ?? "")
    return Number.isFinite(t) ? t : 0
  }
  rows.sort((a, b) => at(b) - at(a))
  return {
    ...(network ?? {}),
    ...(shop ?? {}),
    orders: rows.slice(offset, offset + limit),
    count: (shop?.count ?? shop?.orders?.length ?? 0) + (network?.count ?? network?.orders?.length ?? 0),
    offset,
    limit,
  }
}
