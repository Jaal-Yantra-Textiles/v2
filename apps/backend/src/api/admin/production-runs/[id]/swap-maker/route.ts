import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { swapEstimateMaker } from "../../../../../workflows/design-inquiries/swap-estimate-maker"

const Body = z.object({
  new_maker_id: z.string().min(1),
  reason: z.string().trim().min(3).max(500),
})

/**
 * POST /admin/production-runs/:id/swap-maker — JYT staff move a producer's
 * job from a stalled maker (10 days with no progress) to another maker, on
 * the same rules as the producer's own swap.
 */
export const POST = async (req: MedusaRequest & { params: { id: string } }, res: MedusaResponse) => {
  const parsed = Body.safeParse(req.body ?? {})
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "new_maker_id and a reason (3–500 characters) are required.")
  const result = await swapEstimateMaker(req.scope, {
    run_id: req.params.id,
    new_maker_id: parsed.data.new_maker_id,
    reason: parsed.data.reason,
    actor_type: "admin",
    actor_id: String((req as any).auth_context?.actor_id ?? "admin"),
  })
  res.status(200).json({ swap: result })
}
