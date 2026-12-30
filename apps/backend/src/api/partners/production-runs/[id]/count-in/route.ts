/**
 * @route POST /partners/production-runs/:id/count-in — the producer has the finished sample, and no parcel was recorded
 * @scope partner (the PRODUCER of the run)
 *
 * For a sample handed over in person, or made before parcels were asked for.
 * A sample the maker sent is counted in with `.../transfers/:transferId/receive`.
 * Pressing twice answers with the first count.
 *
 * Body: { quantity?: number (default: all of them), notes?: string }
 * Success: 200 -> { receipt: { transfer_id, run_id, already_received, received_quantity } }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { countInByHand } from "../../../../../lib/count-in-by-hand"
import type { countInSchema } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<z.infer<typeof countInSchema>> & { params: { id: string } },
  res: MedusaResponse
) => {
  const receipt = await countInByHand(req.scope, {
    run_id: req.params.id,
    producer_partner_id: req.auth_context.actor_id,
    quantity: req.validatedBody.quantity,
    notes: req.validatedBody.notes ?? null,
  })
  res.json({ receipt })
}
