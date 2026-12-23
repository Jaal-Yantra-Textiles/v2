import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { voidStoreCredit } from "../../../../../lib/store-credit/grants"
import { VOID_NEEDS_CONFIRM, type VoidStoreCreditBody } from "../../../../../lib/store-credit/validators"

/**
 * POST /admin/store-credits/:id/void   { reason?, preview?, confirm? }
 *
 * Cancel what is LEFT of a store credit. What was already spent stays spent.
 * `preview: true` changes nothing and returns the amount that would be
 * cancelled. The customer is not emailed.
 */
export const POST = async (req: AuthenticatedMedusaRequest<VoidStoreCreditBody>, res: MedusaResponse) => {
  const body = req.validatedBody
  if (!body.preview && !body.confirm) throw new MedusaError(MedusaError.Types.INVALID_DATA, VOID_NEEDS_CONFIRM)
  const result = await voidStoreCredit(req.scope, req.params.id, {
    by: req.auth_context?.actor_id ?? null,
    reason: body.reason ?? null,
    preview: Boolean(body.preview),
  })
  res.json(result)
}
