import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import type { PartnerStoreCreditSettingsBody } from "../../../lib/store-credit/validators"
import { getPartnerFromAuthContext } from "../helpers"

const partnerOf = async (req: AuthenticatedMedusaRequest) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return partner
}

const read = async (req: AuthenticatedMedusaRequest, partnerId: string) => {
  const row = await (req.scope.resolve("partner") as any).retrievePartner(partnerId, {
    select: ["id", "accepts_network_credit"],
  })
  // On unless the partner switched it off.
  return { accepts_network_credit: row?.accepts_network_credit !== false }
}

/**
 * GET /partners/store-credit-settings
 *
 * Does this partner's store accept JYT's network store credit. On unless they
 * switched it off: JYT pays for that credit, so the partner is paid in full
 * either way. Their own store credit is not affected.
 *
 * 200: { store_credit_settings: { accepts_network_credit } }
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  res.json({ store_credit_settings: await read(req, partner.id) })
}

/** POST /partners/store-credit-settings   { accepts_network_credit: boolean } */
export const POST = async (req: AuthenticatedMedusaRequest<PartnerStoreCreditSettingsBody>, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  await (req.scope.resolve("partner") as any).updatePartners({
    id: partner.id,
    accepts_network_credit: req.validatedBody.accepts_network_credit,
  })
  // Read the row back: the answer is what is stored, not what was asked for.
  res.json({ store_credit_settings: await read(req, partner.id) })
}
