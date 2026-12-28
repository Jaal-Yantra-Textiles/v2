import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { requestMakerReplacement } from "../../../../../lib/producer-run-sends"

const Body = z.object({ reason: z.string().trim().min(3).max(500) })

/**
 * POST /partners/production-runs/:id/request-replacement — #3109 gap.
 * The PRODUCER of the run asks JYT to replace a maker who stalled (no progress
 * for 5 days). Staff act on it; nothing about the run changes here.
 */
export async function POST(req: AuthenticatedMedusaRequest & { params: { id: string } }, res: MedusaResponse) {
  const partnerId = req.auth_context?.actor_id
  if (!partnerId) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  const parsed = Body.safeParse(req.body ?? {})
  if (!parsed.success) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say why (reason, 3–500 characters).")
  res.status(200).json(await requestMakerReplacement(req.scope, { runId: req.params.id, partnerId, reason: parsed.data.reason }))
}
