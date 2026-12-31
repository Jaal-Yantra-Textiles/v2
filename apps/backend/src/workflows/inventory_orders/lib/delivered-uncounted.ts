import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import InventoryOrdersStockLocationsLink from "../../../links/inventory-orders-stock-locations"
import { lineLedger, type LineLedger, type ShortfallRow } from "./dispatch-ledger"
import { pickInventoryOrderDestinations } from "./order-destination"

/**
 * Inventory orders the CARRIER delivered that nobody has counted in, and that
 * have no dispatch row either.
 *
 * `listOrdersAwaitingCount` starts from the supplier's dispatch rows. But a
 * parcel we book ourselves (the admin books the courier, the supplier never
 * presses Dispatch) has none — so when the courier delivers it, the order
 * turns `Delivered` and drops out of every list while its stock is still 0.
 * On 2026-12-22 that hid two parcels delivered on 19 Dec: 41 units from
 * Suryaloom at Meridian Tailors and 79 m from a weavers' group (Rs 45,600), and a
 * production run was sent against cloth the books said was not there.
 *
 * `Delivered` is a carrier event and moves no stock; only a receipt does.
 *
 * 🔑 Kept OUT of `listOrdersAwaitingCount` on purpose: that list also drives
 * the reminder job, which messages partners. This one is for our own board.
 */

export const DELIVERED_UNCOUNTED_WINDOW_DAYS = 60
const TOLERANCE = 0.01
const DAY_MS = 86_400_000

const asArray = <T>(v: T | T[] | null | undefined): T[] => (!v ? [] : Array.isArray(v) ? v : [v])

export type DeliveredUncountedLine = LineLedger & { title: string | null }

/**
 * PURE — what is still uncounted on an order the carrier delivered. The whole
 * order is taken as sent (the carrier handed it over), so each line owes
 * ordered − received − recorded short. Null when the order is not `Delivered`,
 * is older than the window, or is fully counted.
 */
export function deliveredUncounted(
  order: { status?: string | null; updated_at?: unknown; orderlines?: any },
  shortfalls: ShortfallRow[] = [],
  now: Date = new Date(),
  windowDays = DELIVERED_UNCOUNTED_WINDOW_DAYS
): { awaiting_quantity: number; lines: DeliveredUncountedLine[]; days_since_delivered: number | null } | null {
  if (String(order?.status) !== "Delivered") return null
  const at = order?.updated_at ? new Date(order.updated_at as any).getTime() : NaN
  const days = Number.isFinite(at) ? Math.max(0, Math.floor((now.getTime() - at) / DAY_MS)) : null
  // An order with no readable date is kept: hiding it is the failure this fixes.
  if (days !== null && days > windowDays) return null

  const lines = asArray<any>(order?.orderlines).filter(Boolean)
  const sent = new Map<string, number>(lines.map((ol) => [String(ol.id), Number(ol.quantity) || 0]))
  const ledgers: DeliveredUncountedLine[] = lines.map((ol) => {
    const item = asArray<any>(ol.inventory_items)[0]
    return { ...lineLedger(ol, sent, shortfalls), title: item?.title ?? item?.sku ?? null }
  })
  const awaiting = ledgers.reduce((s, l) => s + l.awaiting_count, 0)
  if (awaiting <= TOLERANCE) return null
  return {
    awaiting_quantity: Math.round(awaiting * 1000) / 1000,
    lines: ledgers.filter((l) => l.awaiting_count > TOLERANCE),
    days_since_delivered: days,
  }
}

export type DeliveredUncountedOrder = {
  id: string
  status: string
  partner_name: string | null
  destination_location_id: string | null
  destination_name: string | null
  days_since_delivered: number | null
  awaiting_quantity: number
  lines: DeliveredUncountedLine[]
}

export async function listDeliveredUncounted(
  container: any,
  options: { excludeOrderIds?: string[]; now?: Date } = {}
): Promise<DeliveredUncountedOrder[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const fulfilled: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const exclude = new Set(options.excludeOrderIds || [])
  const now = options.now ?? new Date()

  const { data: orders } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "updated_at",
      "orderlines.id",
      "orderlines.quantity",
      "orderlines.line_fulfillments.quantity_delta",
      "orderlines.inventory_items.title",
      "orderlines.inventory_items.sku",
      "partner.id",
      "partner.name",
    ],
    filters: { status: "Delivered" },
  })
  const candidates = asArray<any>(orders).filter((o) => o && !exclude.has(String(o.id)))
  if (!candidates.length) return []

  const ids = candidates.map((o) => String(o.id))
  const shortfalls: any[] = await fulfilled.listInventoryShortfalls({ inventory_order_id: ids }, { take: null })
  // An order with ANY dispatch row belongs to the dispatch ledger's list.
  const dispatches: any[] = await fulfilled.listInventoryDispatches({ inventory_order_id: ids }, { take: null })
  const hasDispatch = new Set(dispatches.map((d) => String(d.inventory_order_id)))

  const found: Array<{ order: any; result: NonNullable<ReturnType<typeof deliveredUncounted>> }> = []
  for (const order of candidates) {
    if (hasDispatch.has(String(order.id))) continue
    const result = deliveredUncounted(
      order,
      shortfalls.filter((s) => String(s.inventory_order_id) === String(order.id)),
      now
    )
    if (result) found.push({ order, result })
  }
  if (!found.length) return []

  const { data: linkRows } = await query.graph({
    entity: (InventoryOrdersStockLocationsLink as any).entryPoint,
    fields: ["inventory_orders_id", "stock_location_id", "to_location", "from_location"],
    filters: { inventory_orders_id: found.map((f) => String(f.order.id)) },
  })
  const destinations = pickInventoryOrderDestinations(linkRows ?? [])
  const locationIds = [...new Set([...destinations.values()].filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (locationIds.length) {
    const { data: locations } = await query.graph({ entity: "stock_location", fields: ["id", "name"], filters: { id: locationIds } })
    for (const l of locations ?? []) names.set(String(l.id), String(l.name ?? ""))
  }

  return found
    .map(({ order, result }) => {
      const destination = destinations.get(String(order.id)) ?? null
      return {
        id: String(order.id),
        status: String(order.status),
        partner_name: (asArray<any>(order.partner)[0]?.name as string) ?? null,
        destination_location_id: destination,
        destination_name: destination ? names.get(destination) ?? null : null,
        days_since_delivered: result.days_since_delivered,
        awaiting_quantity: result.awaiting_quantity,
        lines: result.lines,
      }
    })
    // Longest uncounted first.
    .sort((a, b) => (b.days_since_delivered ?? -1) - (a.days_since_delivered ?? -1))
}
