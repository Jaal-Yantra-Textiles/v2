/**
 * GET /admin/transit-losses — pieces couriers lost between a maker and where
 * they were sent (founder, 2026-12-28). Filter by `status` (claim_open,
 * claimed, claim_rejected, absorbed_by_jyt) or `production_run_id`.
 * `absorbed_by_jyt_amount` is JYT's own loss.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"

const querySchema = z.object({
  status: z.enum(["claim_open", "claimed", "claim_rejected", "absorbed_by_jyt"]).optional(),
  production_run_id: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = querySchema.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
  }
  const { status, production_run_id, limit, offset } = parsed.data
  const service: any = req.scope.resolve(FULLFILLED_ORDERS_MODULE)
  const filters: Record<string, any> = {}
  if (status) filters.status = status
  if (production_run_id) filters.production_run_id = production_run_id
  const [transit_losses, count] = await service.listAndCountTransitLosses(filters, {
    take: limit,
    skip: offset,
    order: { created_at: "DESC" },
  })
  res.json({ transit_losses, count, limit, offset })
}
