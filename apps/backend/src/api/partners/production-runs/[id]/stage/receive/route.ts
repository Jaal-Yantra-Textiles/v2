/**
 * @route POST /partners/production-runs/:id/stage/receive — #2935: the next
 *   stage's maker (or the producer) confirms the pieces from the earlier stage
 *   arrived. If the earlier stage is also finished, this stage's job starts.
 * @scope partner (this run's maker, or the producer who bought the job)
 *
 * Receipt is a person's count, never a carrier scan (#891): a Delivered scan
 * says the box arrived, not what was in it.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { PRODUCTION_RUNS_MODULE } from "../../../../../../modules/production_runs"
import { receiveGoodsTransfer } from "../../../../../../workflows/production-runs/receive-goods-transfer"
import { releaseEstimateStageRun } from "../../../../../../workflows/production-runs/lib/estimate-stage"
import { listIncomingHandovers, loadStageRunForPartner } from "../helpers"

const ReceiveSchema = z.object({
  transfer_id: z.string().min(1),
  /** What was counted. Omit when everything that was sent arrived. */
  received_quantity: z.number().min(0).optional(),
  notes: z.string().max(2000).optional(),
})

export const POST = async (req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const { run, partnerId } = await loadStageRunForPartner(req, req.params.id)

  const parsed = ReceiveSchema.safeParse((req as any).validatedBody || req.body || {})
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Invalid body: ${parsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const body = parsed.data

  // Only a handover addressed to THIS stage can be received here.
  const incoming = await listIncomingHandovers(req.scope, run)
  const transfer = incoming.find((t: any) => t.id === body.transfer_id)
  if (!transfer) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `No pieces ${body.transfer_id} are coming to this job`)
  }

  const received = await receiveGoodsTransfer(req.scope, {
    run_id: String(transfer.production_run_id),
    transfer_id: transfer.id,
    received_quantity: body.received_quantity,
    notes: body.notes ?? null,
    actor_id: partnerId,
    actor_type: "partner",
  })

  // The pieces are here: if the earlier stage is also finished, start this job.
  const runs: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const fresh = await runs.retrieveProductionRun(run.id)
  const release = fresh.status === "approved" ? await releaseEstimateStageRun(req.scope, fresh) : null

  res.json({ received, release })
}
