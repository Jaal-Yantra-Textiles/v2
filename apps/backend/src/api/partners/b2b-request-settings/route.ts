import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listRequestSettings, saveRequestSetting } from "../../../lib/buying-requests/settings"
import { getPartnerFromAuthContext } from "../helpers"
import type { PartnerB2bRequestSettingsType } from "./validators"

const partnerOf = async (req: AuthenticatedMedusaRequest) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return partner
}

/** GET /partners/b2b-request-settings — "Receive B2B buying requests", per shop (#2984). */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  res.json({ stores: await listRequestSettings(req.scope, partner.id) })
}

/** POST /partners/b2b-request-settings  { store_id, receives_b2b_requests } */
export const POST = async (req: AuthenticatedMedusaRequest<PartnerB2bRequestSettingsType>, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  await saveRequestSetting(req.scope, partner.id, req.validatedBody)
  // Read back: the answer is what is stored.
  res.json({ stores: await listRequestSettings(req.scope, partner.id) })
}
