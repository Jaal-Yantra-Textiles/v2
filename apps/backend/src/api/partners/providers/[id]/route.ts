import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { ENCRYPTION_MODULE } from "../../../../modules/encryption"
import { SOCIALS_MODULE } from "../../../../modules/socials"
import { getPartnerFromAuthContext } from "../../helpers"
import { deletePartnerProvider, updatePartnerProvider } from "../lib"
import type { UpdatePartnerProvider } from "../validators"

/** #343 — change or remove the partner's own provider account. */
async function partnerId(req: AuthenticatedMedusaRequest): Promise<string> {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner not found")
  }
  return partner.id
}

export const POST = async (
  req: AuthenticatedMedusaRequest<UpdatePartnerProvider>,
  res: MedusaResponse
) => {
  const id = await partnerId(req)
  const provider = await updatePartnerProvider(
    req.scope.resolve(SOCIALS_MODULE) as any,
    req.scope.resolve(ENCRYPTION_MODULE) as any,
    id,
    req.params.id,
    req.validatedBody
  )
  res.json({ provider })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const id = await partnerId(req)
  res.json(
    await deletePartnerProvider(
      req.scope.resolve(SOCIALS_MODULE) as any,
      id,
      req.params.id,
      req.scope.resolve(ContainerRegistrationKeys.QUERY)
    )
  )
}
