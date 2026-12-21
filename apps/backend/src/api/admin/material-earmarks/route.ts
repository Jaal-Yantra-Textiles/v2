/**
 * @route GET  /admin/material-earmarks — JYT stock held at partners' warehouses (#2990)
 * @route POST /admin/material-earmarks — hold stock at a partner's warehouse for a producer
 * @scope admin
 *
 * JYT buys fabric straight into a maker's warehouse; this is what keeps it
 * JYT's there: it is reserved at once, left out of the maker's "Sell to other
 * partners", and offered only to the producer it is held for.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { createMaterialEarmark } from "../../../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { adminCreateMaterialEarmarkSchema } from "./validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
  const q = (req.query ?? {}) as Record<string, any>
  const filters: Record<string, any> = {}
  for (const key of ["status", "held_for_partner_id", "holder_partner_id", "inventory_item_id"]) {
    if (typeof q[key] === "string" && q[key]) filters[key] = q[key]
  }
  const [rows, count] = await svc.listAndCountMaterialEarmarks(filters, {
    take: Math.min(200, Number(q.limit) || 50),
    skip: Number(q.offset) || 0,
    order: { created_at: "DESC" },
  })
  res.json({
    earmarks: rows.map((e: any) => ({ ...e, quantity: Number(e.quantity), unit_cost: e.unit_cost == null ? null : Number(e.unit_cost) })),
    count,
  })
}

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = adminCreateMaterialEarmarkSchema.safeParse((req as any).validatedBody ?? req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`)
  }
  const earmark = await createMaterialEarmark(req.scope, {
    ...parsed.data,
    created_by: (req as any).auth_context?.actor_id ?? null,
  })
  res.status(201).json({ earmark })
}
