// #342 Chunk 5 — the partner orders surface is split by "kind" (which unified
// link is present): retail customer orders vs design/inventory work-orders. The
// kind is derived from the route segment after `/orders` and drives both the
// standard `OrderListTable` and the experimental `ConfigurableOrderListTable`
// (so the configurable table filters natively by kind instead of deferring to
// the standard one). Shared here to keep the two tables in lockstep.

export type OrderKind =
  | "retail"
  | "design"
  | "inventory"
  | "all"
  | "ship_for_sellers"
  | "incoming"

// #2948 — Orders is ONE list (founder, 2026-12-20). `/orders` is All; each
// Type is a path the server list understands as `?kind=`. The detail route
// `/orders/:id` renders a different component, so the segment after "orders"
// here is always a Type.
const KIND_BY_SEGMENT: Record<string, OrderKind> = {
  "": "all",
  all: "all",
  retail: "retail",
  design: "design",
  inventory: "inventory",
  "ship-for-sellers": "ship_for_sellers",
  incoming: "incoming",
}

export const deriveOrderKind = (pathname: string): OrderKind =>
  KIND_BY_SEGMENT[pathname.split("/").filter(Boolean)[1] ?? ""] ?? "all"

export const KIND_HEADINGS: Record<OrderKind, string> = {
  retail: "Retail orders",
  design: "Design orders",
  inventory: "Inventory orders",
  all: "All orders",
  ship_for_sellers: "Ship for sellers",
  incoming: "Incoming deliveries",
}

// Work orders and the #2948 extra rows have no customer, sales channel, or
// payment/fulfillment status — those retail columns render empty for them.
// `all` mixes in retail, so it keeps every column.
export const isPureWorkOrderKind = (kind: OrderKind): boolean =>
  kind === "design" ||
  kind === "inventory" ||
  kind === "ship_for_sellers" ||
  kind === "incoming"

/** What each row is, as the Type column says it. */
export const ROW_KIND_LABEL: Record<string, string> = {
  retail: "Retail",
  design: "Design order",
  inventory: "Inventory",
  dropship: "Ship for seller",
  incoming: "Incoming delivery",
  design_draft: "Design",
}

/** Where a row opens: the server's `link` for the #2948 extra rows, else the order. */
export const rowLink = (row: { id: string; link?: string | null }): string =>
  row.link || `/orders/${row.id}`
