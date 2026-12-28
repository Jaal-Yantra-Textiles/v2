import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { swapEstimateMaker } from "../../../../../workflows/design-inquiries/swap-estimate-maker"

const Body = z.object({
  new_maker_id: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
})

/**
 * POST /partners/production-runs/:id/swap-maker — the PRODUCER moves their job
 * from a maker with no progress for 10 days to another maker, at the agreed
 * rate (founder 2026-12-28). The first maker is paid for what they made; the
 * new maker must accept. Anyone but the run's producer: 404.
 */
export async function POST(req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const parsed = Body.safeParse(req.body ?? {})
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "new_maker_id and a reason (3–500 characters) are required.")
  const result = await swapEstimateMaker(req.scope, {
    run_id: req.params.id,
    new_maker_id: parsed.data.new_maker_id,
    reason: parsed.data.reason,
    actor_type: "partner",
    actor_id: partnerId,
  })
  res.status(200).json({ swap: result })
}
