/**
 * @route GET /admin/purchase-bill-materials — JYT material lines on producers' bills (#2990)
 * @scope admin
 *
 * Filters: design_id, producer_partner_id, maker_partner_id, status. Shows the
 * full freight JYT paid next to the producer's half, so the absorbed part is visible.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { toMaterialLineView } from "../../../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
  const q = (req.query ?? {}) as Record<string, any>
  const filters: Record<string, any> = {}
  for (const key of ["design_id", "producer_partner_id", "maker_partner_id", "status"]) {
    if (typeof q[key] === "string" && q[key]) filters[key] = q[key]
  }
  const [rows, count] = await svc.listAndCountPurchaseBillMaterials(filters, {
    take: Math.min(200, Number(q.limit) || 50),
    skip: Number(q.offset) || 0,
    order: { created_at: "DESC" },
  })
  res.json({
    materials: rows.map((l: any) => ({
      ...toMaterialLineView(l),
      producer_partner_id: l.producer_partner_id,
      freight_actual_amount: l.freight_actual_amount == null ? null : Number(l.freight_actual_amount),
      freight_absorbed_by_jyt:
        l.freight_actual_amount == null ? null : Math.round((Number(l.freight_actual_amount) - Number(l.freight_amount ?? 0)) * 100) / 100,
      leftover_earmark_id: l.leftover_earmark_id ?? null,
      leftover_review: l.metadata?.leftover_review ?? null,
      quality_failure: l.metadata?.quality_failure ?? null,
    })),
    count,
  })
}
