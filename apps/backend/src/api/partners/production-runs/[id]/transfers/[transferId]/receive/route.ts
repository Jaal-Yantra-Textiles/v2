/**
 * @route POST /partners/production-runs/:id/transfers/:transferId/receive — the producer confirms the maker's pieces arrived
 * @scope partner (the PRODUCER of the run: the partner who hired the maker)
 *
 * The last hop of the shared producer ↔ maker flow. The maker sends the
 * finished pieces with `POST /partners/production-runs/:id/transfers` (to where
 * the producer set with `.../send-to`); the producer counts them here. This
 * moves the stock into the producer's warehouse — only a receiver's count does.
 *
 * Only a transfer coming to one of the producer's own warehouses can be
 * received here; anything else, and a run that is not theirs, reads as 404.
 * Receiving again returns the first receipt (`already_received: true`) and
 * moves nothing.
 *
 * Body: { received_quantity?: number (default: what was sent), notes?: string }
 * Success: 200 -> { receipt: { transfer_id, run_id, already_received, received_quantity, moved } }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { producerReceiveGoodsWorkflow } from "../../../../../../../workflows/production-runs/producer-receive-goods"

const ReceiveSchema = z.object({
  received_quantity: z.number().min(0).optional(),
  notes: z.string().trim().max(1000).optional(),
})

export const POST = async (
  req: AuthenticatedMedusaRequest & { params: { id: string; transferId: string } },
  res: MedusaResponse
) => {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  }
  const parsed = ReceiveSchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
    )
  }
  const { result } = await producerReceiveGoodsWorkflow(req.scope).run({
    input: {
      run_id: req.params.id,
      transfer_id: req.params.transferId,
      producer_partner_id: partnerId,
      received_quantity: parsed.data.received_quantity,
      notes: parsed.data.notes ?? null,
    },
  })
  res.status(200).json({
    receipt: {
      transfer_id: result.transfer_id,
      run_id: result.run_id,
      already_received: result.already_received,
      received_quantity: result.received_quantity,
      moved: result.moved,
    },
  })
}
