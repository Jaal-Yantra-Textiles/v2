import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { cancelDraftRunTransfer } from "../../../../../../lib/producer-run-sends"

/**
 * DELETE /partners/production-runs/:id/transfers/:transferId — #3109 gap.
 *
 * Cancel a hop that was never booked (`draft`): the run's maker, or the
 * producer who hired them. A booked hop (`in_transit`) is refused — cancelling
 * a waybill is a carrier operation, and the row must not pretend otherwise.
 * Anyone else: 404.
 */
export async function DELETE(
  req: AuthenticatedMedusaRequest & { params: { id: string; transferId: string } },
  res: MedusaResponse
) {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  }
  const result = await cancelDraftRunTransfer(req.scope, {
    runId: req.params.id,
    transferId: req.params.transferId,
    partnerId,
  })
  res.status(200).json(result)
}
