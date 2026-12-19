import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { notifyCustomerOfCompletedRun } from "../../../../../lib/run-completed-customer-notice"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import { ProductionRunNotifyCustomerBody } from "./validators"

const ensureRun = async (req: AuthenticatedMedusaRequest, runId: string) => {
  const service: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const run = await service.retrieveProductionRun(runId).catch(() => null)
  if (!run) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${runId} not found`)
  }
}

/**
 * GET /admin/production-runs/:id/notify-customer
 *
 * Would the design's customer get the "Production complete" email for this
 * run, and who are they? Reads only: `status` is would_queue, already_sent,
 * already_queued, or the reason it cannot go (no_customer, stages_pending…).
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const runId = req.params.id
  await ensureRun(req, runId)
  const result = await notifyCustomerOfCompletedRun(req.scope, runId, { preview: true })
  res.json({ notice: result })
}

/**
 * POST /admin/production-runs/:id/notify-customer   { force?: boolean }
 *
 * Queue the "Production complete" email to the design's customer — for a run
 * completed before completions sent it themselves (founder 2026-12-19), or to
 * send it again with `force`. The flush job sends it within a minute or two.
 */
export const POST = async (
  req: AuthenticatedMedusaRequest<ProductionRunNotifyCustomerBody>,
  res: MedusaResponse
) => {
  const runId = req.params.id
  await ensureRun(req, runId)
  const result = await notifyCustomerOfCompletedRun(req.scope, runId, {
    force: !!req.validatedBody?.force,
    actor: { type: "admin", id: (req as any).auth_context?.actor_id ?? null },
  })
  res.json({ notice: result })
}
