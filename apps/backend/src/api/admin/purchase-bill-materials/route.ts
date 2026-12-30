/**
 * @route GET /admin/purchase-bill-materials — JYT material lines on producers' bills (#2990)
 * @scope admin
 *
 * Filters: design_id, producer_partner_id, maker_partner_id, status. Shows the
 * full freight JYT paid next to the producer's half, so the absorbed part is visible.
 * `needs_look=true`: only lines waiting for a person (a finished run with no
 * fabric use logged, cut fabric on cancelled work, an open shortfall).
 * Each line carries the producer's, maker's and design's names.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { toMaterialLineView } from "../../../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { materialNeedsALook, readMaterialNames } from "./lib"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
  const q = (req.query ?? {}) as Record<string, any>
  const filters: Record<string, any> = {}
  for (const key of ["design_id", "producer_partner_id", "maker_partner_id", "status"]) {
    if (typeof q[key] === "string" && q[key]) filters[key] = q[key]
  }
  const take = Math.min(200, Number(q.limit) || 50)
  const skip = Number(q.offset) || 0
  let rows: any[]
  let count: number
  if (String(q.needs_look ?? "") === "true") {
    // The flags live in metadata, so they are picked in memory. Only lines a
    // person can still act on are read: the list stays short.
    const all: any[] = await svc.listPurchaseBillMaterials(
      { ...filters, status: filters.status ?? ["active", "awaiting_payment"] },
      { take: null, order: { created_at: "DESC" } }
    )
    const flagged = all.filter((l) => materialNeedsALook(l))
    count = flagged.length
    rows = flagged.slice(skip, skip + take)
  } else {
    ;[rows, count] = await svc.listAndCountPurchaseBillMaterials(filters, { take, skip, order: { created_at: "DESC" } })
  }
  const names = await readMaterialNames(req.scope, {
    partner_ids: rows.flatMap((l) => [l.producer_partner_id, l.maker_partner_id]),
    design_ids: rows.map((l) => l.design_id),
  })
  res.json({
    materials: rows.map((l: any) => ({
      ...toMaterialLineView(l, { maker_name: names.partners.get(l.maker_partner_id) ?? null }),
      producer_partner_id: l.producer_partner_id,
      producer_name: names.partners.get(l.producer_partner_id) ?? null,
      design_name: names.designs.get(l.design_id) ?? null,
      consumed_quantity: l.consumed_quantity == null ? null : Number(l.consumed_quantity),
      freight_actual_amount: l.freight_actual_amount == null ? null : Number(l.freight_actual_amount),
      freight_absorbed_by_jyt:
        l.freight_actual_amount == null ? null : Math.round((Number(l.freight_actual_amount) - Number(l.freight_amount ?? 0)) * 100) / 100,
      /** Whole packs at the SUPPLIER's discount: what JYT owes them less for these packs, before tax. */
      supplier_pack_discount:
        l.pack_discount_from_supplier && l.list_unit_cost != null
          ? Math.round((Number(l.list_unit_cost) - Number(l.unit_cost)) * Number(l.quantity) * 100) / 100
          : null,
      leftover_earmark_id: l.leftover_earmark_id ?? null,
      leftover_review: l.metadata?.leftover_review ?? null,
      cancel_review: l.metadata?.cancel_review ?? null,
      quality_failure: l.metadata?.quality_failure ?? null,
      needs_look: materialNeedsALook(l),
    })),
    count,
  })
}
