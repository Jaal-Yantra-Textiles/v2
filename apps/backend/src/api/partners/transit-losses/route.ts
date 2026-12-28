/**
 * GET /partners/transit-losses — pieces lost in transit on jobs you (the
 * producer) paid for, and how each makes you whole (founder, 2026-12-28).
 * Optional `?production_run_id=` (the maker's run or your own run of the job).
 * An unchosen loss lists `choices`: `credit` or `replacement`.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { transitLossView } from "../../../lib/transit-loss-choice"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import { PRODUCTION_RUNS_MODULE } from "../../../modules/production_runs"

const querySchema = z.object({
  production_run_id: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
})

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const parsed = querySchema.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
  }
  const { production_run_id, limit, offset } = parsed.data
  const filters: Record<string, any> = { producer_partner_id: partnerId }
  if (production_run_id) {
    // The producer's own run of a job: its losses are on the maker's child runs.
    const runs: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
    const children: any[] = await runs.listProductionRuns({ parent_run_id: production_run_id }).catch(() => [])
    filters.production_run_id = [production_run_id, ...children.map((c) => c.id)]
  }
  const service: any = req.scope.resolve(FULLFILLED_ORDERS_MODULE)
  const [rows, count] = await service.listAndCountTransitLosses(filters, {
    take: limit,
    skip: offset,
    order: { created_at: "DESC" },
  })
  const transit_losses: any[] = []
  for (const r of rows) transit_losses.push(await transitLossView(req.scope, r))
  res.json({ transit_losses, count, limit, offset })
}
