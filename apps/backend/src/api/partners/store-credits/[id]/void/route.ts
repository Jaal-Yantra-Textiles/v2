import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { voidStoreCredit } from "../../../../../lib/store-credit/grants"
import { VOID_NEEDS_CONFIRM, type VoidStoreCreditBody } from "../../../../../lib/store-credit/validators"
import { getPartnerFromAuthContext } from "../../../helpers"

/**
 * POST /partners/store-credits/:id/void   { reason?, preview?, confirm? }
 *
 * Cancel what is left of a credit this partner gave. A credit someone else
 * gave (another partner's, or JYT's network credit) reads as not found.
 */
export const POST = async (req: AuthenticatedMedusaRequest<VoidStoreCreditBody>, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  const body = req.validatedBody
  if (!body.preview && !body.confirm) throw new MedusaError(MedusaError.Types.INVALID_DATA, VOID_NEEDS_CONFIRM)

  const result = await voidStoreCredit(req.scope, req.params.id, {
    by: req.auth_context?.actor_id ?? null,
    reason: body.reason ?? null,
    partnerId: partner.id,
    preview: Boolean(body.preview),
  })
  const { account_id, ...grant } = result.grant
  res.json({ ...result, grant })
}
