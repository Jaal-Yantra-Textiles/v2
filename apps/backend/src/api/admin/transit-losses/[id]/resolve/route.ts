/**
 * POST /admin/transit-losses/:id/resolve — close an insured courier claim
 * (founder, 2026-12-28).
 *   { outcome: "claimed", recovered_amount, note? }  courier paid; JYT carries any gap
 *   { outcome: "rejected", note? }                    JYT absorbs the whole loss
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { resolveTransitLoss } from "../../../../../lib/transit-loss"

const bodySchema = z.object({
  outcome: z.enum(["claimed", "rejected"]),
  recovered_amount: z.number().positive().optional(),
  note: z.string().max(2000).optional(),
})

export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const parsed = bodySchema.safeParse(req.body ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
  }
  const transit_loss = await resolveTransitLoss(req.scope, req.params.id, {
    ...parsed.data,
    actor_id: (req as any).auth_context?.actor_id ?? null,
  })
  res.json({ transit_loss })
}
