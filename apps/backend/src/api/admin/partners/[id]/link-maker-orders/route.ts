/**
 * GET /admin/partners/:id/link-maker-orders — #3062: maker orders for staff.
 * This partner's as the seller (default) or, with `?role=maker`, the ones they
 * ship. `?status=` narrows to one status.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listMakerOrdersForStaff } from "../../../../../lib/jyt-link-maker-items"
import { requirePartner } from "../../../../../lib/require-partner"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  await requirePartner(req.scope, String(req.params.id))
  const role = req.query.role === "maker" ? "maker" : "seller"
  const status = typeof req.query.status === "string" && req.query.status ? req.query.status : undefined
  // `?attention=true`: only the ones someone at JYT should look at (silent maker, overdue label, open return).
  const attention = req.query.attention === "true"
  const orders = await listMakerOrdersForStaff(req.scope, String(req.params.id), { role, status, attention })
  res.json({ orders, count: orders.length, role })
}
