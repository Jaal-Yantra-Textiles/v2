/**
 * @route POST /partners/inquiries/:inquiryId/fabric-offer — the maker offers a fabric of their own
 * @route DELETE … — and takes it back
 * @scope partner (a maker who was asked)
 *
 * JYT staff verify it first; until then the producer sees nothing of it. A
 * change is a new offer, verified again.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { offerForMaker, offerOwnFabric, withdrawOwnFabric } from "../../../../../lib/maker-fabric-offer"
import { loadInquiryForPartner } from "../../../../../modules/design_inquiry/lib/partner-inquiry-access"
import { getPartnerFromAuthContext } from "../../../helpers"
import type { PartnerOfferFabricReq } from "../../validators"

const asked = async (req: AuthenticatedMedusaRequest<any>) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner?.id) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return { partner, ...(await loadInquiryForPartner(req.scope, { inquiry_id: req.params.inquiryId, partner_id: partner.id })) }
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerOfferFabricReq>, res: MedusaResponse) => {
  const { partner, inquiry, response } = await asked(req)
  const offer = await offerOwnFabric(req.scope, { inquiry, response, maker_name: (partner as any).name ?? null, offer: req.validatedBody })
  res.status(201).json({ fabric_offer: offerForMaker(offer) })
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { response } = await asked(req)
  await withdrawOwnFabric(req.scope, response)
  res.json({ fabric_offer: null })
}
