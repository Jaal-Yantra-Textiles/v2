import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { forgetFacebookApp } from "../../../../lib/social-sign-in/identity"
import { ENCRYPTION_MODULE } from "../../../../modules/encryption"
import { SOCIALS_MODULE } from "../../../../modules/socials"
import { getPartnerFromAuthContext } from "../../helpers"
import { deletePartnerProvider, getOwnRow, updatePartnerProvider } from "../lib"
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
  const socials = req.scope.resolve(SOCIALS_MODULE) as any
  const before = (await getOwnRow(socials, id, req.params.id)).api_config
  const provider = await updatePartnerProvider(
    socials,
    req.scope.resolve(ENCRYPTION_MODULE) as any,
    id,
    req.params.id,
    req.validatedBody
  )
  if (before?.provider === "facebook" && provider.client_id !== before.client_id) {
    await forgetFacebookApp(req.scope, before.client_id)
  }
  res.json({ provider })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const id = await partnerId(req)
  const socials = req.scope.resolve(SOCIALS_MODULE) as any
  const row = await getOwnRow(socials, id, req.params.id)
  const answer = await deletePartnerProvider(
    socials,
    id,
    req.params.id,
    req.scope.resolve(ContainerRegistrationKeys.QUERY)
  )
  if (row.api_config?.provider === "facebook") await forgetFacebookApp(req.scope, row.api_config.client_id)
  res.json(answer)
}
