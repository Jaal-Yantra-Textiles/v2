import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { ENCRYPTION_MODULE } from "../../../modules/encryption"
import { SOCIALS_MODULE } from "../../../modules/socials"
import { getPartnerFromAuthContext } from "../helpers"
import { listPartnerProviders, savePartnerProvider } from "./lib"
import type { CreatePartnerProvider } from "./validators"

/**
 * #343 — Settings → Providers. GET: each category with "JYT default" or the
 * partner's own account (secrets never returned, only a masked hint).
 * POST: add or replace the partner's own account for a category.
 */
async function partnerId(req: AuthenticatedMedusaRequest): Promise<string> {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  }
  return partner.id
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const id = await partnerId(req)
  res.json(await listPartnerProviders(req.scope.resolve(SOCIALS_MODULE) as any, id))
}

export const POST = async (
  req: AuthenticatedMedusaRequest<CreatePartnerProvider>,
  res: MedusaResponse
) => {
  const id = await partnerId(req)
  const { provider, created } = await savePartnerProvider(
    req.scope.resolve(SOCIALS_MODULE) as any,
    req.scope.resolve(ENCRYPTION_MODULE) as any,
    id,
    req.validatedBody
  )
  res.status(created ? 201 : 200).json({ provider })
}
