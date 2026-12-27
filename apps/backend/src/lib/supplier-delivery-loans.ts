import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { resolveInventoryOrderDestination } from "../workflows/inventory_orders/lib/order-destination"

/**
 * #3062 slice 3 — kept apart from `supplier-to-maker.ts` so the run-material
 * readers (`material-loans`, the consumption apply) can use it without an
 * import cycle back through the reservation reconciler.
 */
/**
 * Material a supplier delivered straight to a run's maker, as LOAN rows the
 * run's material reconciler already understands: counted-in quantity at the
 * maker's warehouse, held for that run until used. Never returned to the
 * supplier (`return_to_origin` false); what is left stays at the maker, the
 * producer's, as with a hand-delivered loan nobody asked back.
 */
export type SupplierDeliveryLoanRow = {
  id: string
  for_production_run_id: string
  order_id: string
  inventory_item_id: string | null
  from_location_id: string
  to_location_id: string | null
  quantity: number | null
  received_quantity: number | null
  received_at: string | Date | null
  status: string | null
  return_to_origin: boolean
}

export async function readSupplierDeliveryLoans(
  container: any,
  runIds: string[]
): Promise<SupplierDeliveryLoanRow[]> {
  if (!runIds.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "status",
      "for_production_run_id",
      "orderlines.id",
      "orderlines.quantity",
      "orderlines.inventory_items.id",
      "orderlines.line_fulfillments.quantity_delta",
      "orderlines.line_fulfillments.created_at",
    ],
    filters: { for_production_run_id: runIds },
  })
  const out: SupplierDeliveryLoanRow[] = []
  for (const o of (data ?? []) as any[]) {
    if (!o.for_production_run_id || o.status === "Cancelled") continue
    const destination = await resolveInventoryOrderDestination(container, o.id)
    for (const l of (o.orderlines ?? []) as any[]) {
      const fulfillments = (l.line_fulfillments ?? []) as any[]
      const received = fulfillments.reduce((s, f) => s + (Number(f?.quantity_delta) || 0), 0)
      const last = fulfillments
        .map((f) => (f?.created_at ? new Date(f.created_at).getTime() : 0))
        .reduce((m, t) => Math.max(m, t), 0)
      out.push({
        id: `supplier_delivery:${l.id}`,
        for_production_run_id: o.for_production_run_id,
        order_id: o.id,
        inventory_item_id: (l.inventory_items ?? [])[0]?.id ?? null,
        // The origin is irrelevant: these are never sent back.
        from_location_id: "",
        to_location_id: destination,
        quantity: Number(l.quantity) || null,
        received_quantity: received,
        received_at: last ? new Date(last) : null,
        status: received > 0 ? "delivered" : "in_transit",
        return_to_origin: false,
      })
    }
  }
  return out
}

