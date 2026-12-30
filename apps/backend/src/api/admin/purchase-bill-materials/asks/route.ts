/**
 * @route GET /admin/purchase-bill-materials/asks — producers asking JYT for fabric
 * @scope admin
 *
 * Filters: status (open | answered | closed), partner_id. Newest first.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listMaterialAsksForStaff } from "../../../../lib/material-asks"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const q = (req.query ?? {}) as Record<string, any>
  const filters: Record<string, unknown> = {}
  for (const key of ["status", "partner_id"]) if (typeof q[key] === "string" && q[key]) filters[key] = q[key]
  res.json(
    await listMaterialAsksForStaff(req.scope, filters, {
      take: Math.min(200, Math.max(1, Number(q.limit) || 50)),
      skip: Math.max(0, Number(q.offset) || 0),
    })
  )
}
