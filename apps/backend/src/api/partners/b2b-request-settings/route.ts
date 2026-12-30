import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listRequestSettings, saveRequestSetting } from "../../../lib/buying-requests/settings"
import { depositRefundDays, depositRules } from "../../../modules/partner-quote/lib/buying-request"
import { getPartnerFromAuthContext } from "../helpers"
import type { PartnerB2bRequestSettingsType } from "./validators"

const partnerOf = async (req: AuthenticatedMedusaRequest) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return partner
}

/** `refund_days`: how long a buyer waits for a quote before the deposit goes back. */
const answer = async (req: AuthenticatedMedusaRequest, partnerId: string) => ({
  stores: await listRequestSettings(req.scope, partnerId),
  refund_days: depositRefundDays(),
  deposit_percent: depositRules().percent,
})

/** GET /partners/b2b-request-settings — "Receive B2B buying requests", per shop (#2984). */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  res.json(await answer(req, partner.id))
}

/** POST /partners/b2b-request-settings  { store_id, receives_b2b_requests } */
export const POST = async (req: AuthenticatedMedusaRequest<PartnerB2bRequestSettingsType>, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  const { store_id, receives_b2b_requests } = req.validatedBody
  await saveRequestSetting(req.scope, partner.id, { store_id, receives_b2b_requests })
  // Read back: the answer is what is stored.
  res.json(await answer(req, partner.id))
}
