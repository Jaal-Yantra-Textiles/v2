/**
 * GET /admin/transit-losses — pieces couriers lost between a maker and where
 * they were sent (founder, 2026-12-28). Filter by `status` (claim_open,
 * claimed, claim_rejected, absorbed_by_jyt) or `production_run_id`.
 * `absorbed_by_jyt_amount` is JYT's own loss.
 *
 * Founder 2026-12-28 — each row also says how the PRODUCER is made whole
 * (`producer_choice`: credit | replacement | null). Filter `producer_partner_id`,
 * or `unchosen=true` for losses still waiting on the producer.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { transitLossView } from "../../../lib/transit-loss-choice"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"

const querySchema = z.object({
  status: z.enum(["claim_open", "claimed", "claim_rejected", "absorbed_by_jyt"]).optional(),
  production_run_id: z.string().min(1).optional(),
  producer_partner_id: z.string().min(1).optional(),
  producer_choice: z.enum(["credit", "replacement"]).optional(),
  unchosen: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = querySchema.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
  }
  const { status, production_run_id, producer_partner_id, producer_choice, unchosen, limit, offset } = parsed.data
  const service: any = req.scope.resolve(FULLFILLED_ORDERS_MODULE)
  const filters: Record<string, any> = {}
  if (status) filters.status = status
  if (production_run_id) filters.production_run_id = production_run_id
  if (producer_partner_id) filters.producer_partner_id = producer_partner_id
  if (producer_choice) filters.producer_choice = producer_choice
  else if (unchosen === "true") filters.producer_choice = null
  const [rows, count] = await service.listAndCountTransitLosses(filters, {
    take: limit,
    skip: offset,
    order: { created_at: "DESC" },
  })
  const transit_losses: any[] = []
  for (const r of rows) transit_losses.push({ ...r, ...(await transitLossView(req.scope, r)) })
  res.json({ transit_losses, count, limit, offset })
}
