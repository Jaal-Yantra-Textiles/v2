/**
 * #2286 — the receiving partner's view of inventory orders delivered to their
 * warehouse. Shared by the partner route and its admin inspection mirror.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { RECEIVABLE_STATUSES } from "../../../workflows/inventory_orders/lib/plan-inventory-order-receipt"
import {
  listInventoryOrderIdsDeliveredTo,
  pickInventoryOrderDestinations,
} from "../../../workflows/inventory_orders/lib/order-destination"
import InventoryOrdersStockLocationsLink from "../../../links/inventory-orders-stock-locations"

const round = (n: number) => Math.round(n * 1000) / 1000

export type IncomingTracking = { number: string; url: string | null; carrier: string | null }

/**
 * #2732 — every tracking number the buyer can follow: booked shipments (not
 * cancelled) and the numbers a supplier typed when they marked it dispatched.
 */
export function trackingFor(o: any): IncomingTracking[] {
  const out: IncomingTracking[] = []
  const seen = new Set<string>()
  const add = (number: unknown, url: unknown, carrier: unknown) => {
    const n = typeof number === "string" ? number.trim() : ""
    if (!n || seen.has(n)) return
    seen.add(n)
    out.push({ number: n, url: typeof url === "string" && url ? url : null, carrier: typeof carrier === "string" && carrier ? carrier : null })
  }
  for (const sh of (o.inventory_shipments ?? []) as any[]) {
    if (!sh || sh.status === "cancelled") continue
    add(sh.awb || sh.tracking_number, sh.tracking_url, sh.carrier)
  }
  const history = Array.isArray(o.metadata?.partner_dispatch_history) ? o.metadata.partner_dispatch_history : []
  for (const h of history) add(h?.tracking_number, null, null)
  add(o.metadata?.partner_tracking_number, null, null)
  return out
}

export async function readIncomingDeliveries(container: any, locationId: string, includeAll: boolean) {
  const ids = await listInventoryOrderIdsDeliveredTo(container, locationId)
  if (!ids.length) return []

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "order_date",
      "expected_delivery_date",
      "is_sample",
      "created_at",
      "metadata",
      "supplier_partner_id",
      "deliver_to_partner_id",
      "for_production_run_id",
      "inventory_shipments.awb",
      "inventory_shipments.tracking_number",
      "inventory_shipments.tracking_url",
      "inventory_shipments.carrier",
      "inventory_shipments.status",
      "orderlines.id",
      "orderlines.quantity",
      "orderlines.material_name",
      "orderlines.inventory_items.id",
      "orderlines.inventory_items.title",
      "orderlines.inventory_items.unit_of_measure",
      "orderlines.line_fulfillments.quantity_delta",
    ],
    filters: { id: ids },
  })

  // The source end of each route — the supplier's warehouse name is the only
  // "who is sending this" a receiving partner needs.
  const { data: linkRows } = await query.graph({
    entity: (InventoryOrdersStockLocationsLink as any).entryPoint,
    fields: ["inventory_orders_id", "stock_location_id", "from_location", "to_location", "stock_location.name"],
    filters: { inventory_orders_id: ids },
  })
  const sourceName = new Map<string, string | null>()
  for (const r of linkRows ?? []) {
    if (r?.from_location) sourceName.set(r.inventory_orders_id, r?.stock_location?.name ?? null)
  }
  // #2732: name the SUPPLIER (the partner selling), not their warehouse.
  const supplierIds = [...new Set((orders ?? []).map((o: any) => o.supplier_partner_id).filter(Boolean))]
  const supplierName = new Map<string, string>()
  if (supplierIds.length) {
    const { data: partners } = await query.graph({
      entity: "partner",
      fields: ["id", "name"],
      filters: { id: supplierIds },
    })
    for (const p of partners ?? []) if (p?.name) supplierName.set(p.id, p.name)
  }

  // Belt and braces: only orders whose destination is still this location.
  const dest = pickInventoryOrderDestinations(linkRows ?? [])

  const out = (orders ?? [])
    .filter((o: any) => dest.get(o.id) === locationId && o.status !== "Cancelled")
    // #3062 slice 3 — a producer's purchase delivered to a maker reaches the
    // maker's screen only once paid and sent to the supplier, like the supplier's.
    .filter((o: any) => !(o.deliver_to_partner_id && o.status === "Pending"))
    .map((o: any) => {
      const lines = (o.orderlines ?? []).filter(Boolean).map((l: any) => {
        const ordered = Number(l.quantity) || 0
        const received = round(
          ((l.line_fulfillments ?? []) as any[]).reduce((s, f) => s + (Number(f?.quantity_delta) || 0), 0)
        )
        const item = (l.inventory_items ?? [])[0]
        return {
          id: l.id,
          name: l.material_name || item?.title || null,
          unit: item?.unit_of_measure ?? null,
          ordered,
          received,
          outstanding: round(Math.max(0, ordered - received)),
        }
      })
      const outstanding = round(lines.reduce((s: number, l: any) => s + l.outstanding, 0))
      const receivable = RECEIVABLE_STATUSES.has(String(o.status))
      return {
        id: o.id,
        status: o.status,
        order_date: o.order_date,
        expected_delivery_date: o.expected_delivery_date,
        is_sample: !!o.is_sample,
        // #3062 slice 3 — set aside for this job once counted in.
        for_production_run_id: o.for_production_run_id ?? null,
        from: (o.supplier_partner_id && supplierName.get(o.supplier_partner_id)) || sourceName.get(o.id) || null,
        from_warehouse: sourceName.get(o.id) ?? null,
        tracking: trackingFor(o),
        invoice_number: o.metadata?.invoice_number ?? null,
        lines,
        outstanding,
        fully_received: outstanding === 0 && lines.length > 0,
        // Why a Confirm button is not offered, in the partner's terms.
        can_confirm: receivable && outstanding > 0,
        cannot_confirm_reason: !receivable
          ? "not_dispatched"
          : outstanding === 0
          ? "fully_received"
          : null,
        created_at: o.created_at,
      }
    })
    .filter((d: any) => includeAll || !d.fully_received)
    .sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)))

  return out
}

