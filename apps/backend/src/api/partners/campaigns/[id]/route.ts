import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { updateCampaignsWorkflow } from "@medusajs/medusa/core-flows"

import { storeCampaignIdentifier, withPlainIdentifiers } from "../../../../lib/partner-campaign-identifier"
import { assertPartnerOwnsCampaign, deletePartnerCampaign, readPartnerCampaigns } from "../../../../lib/partner-campaigns"
import { partnerIdOf } from "../../promotions/helpers"

const respond = async (req: AuthenticatedMedusaRequest, res: MedusaResponse, partnerId: string) => {
  const { campaigns } = await readPartnerCampaigns(req.scope, partnerId, {
    ids: [req.params.id],
    fields: req.queryConfig.fields,
  })
  res.status(200).json({ campaign: campaigns[0] })
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = partnerIdOf(req)
  await assertPartnerOwnsCampaign(req.scope, partnerId, req.params.id)
  await respond(req, res, partnerId)
}

export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const partnerId = partnerIdOf(req)
  await assertPartnerOwnsCampaign(req.scope, partnerId, req.params.id)
  const { additional_data, ...rest } = req.validatedBody as any
  await withPlainIdentifiers(partnerId, () =>
    updateCampaignsWorkflow(req.scope).run({
      // The id goes last: core's update schema is not strict about extra keys.
      input: { campaignsData: [{ ...storeCampaignIdentifier(partnerId, rest), id: req.params.id }], additional_data },
    })
  )
  await respond(req, res, partnerId)
}

/**
 * DELETE /partners/campaigns/:id. Its coupons come out and keep working as
 * plain coupons. When the campaign limited them, `?coupons=keep|stop` has to
 * say what becomes of them; admin's route has no such parameter.
 */
export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  const partnerId = partnerIdOf(req)
  const { coupons } = req.query
  if (coupons !== undefined && coupons !== "keep" && coupons !== "stop") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "coupons must be keep or stop.")
  }
  await assertPartnerOwnsCampaign(req.scope, partnerId, id)
  await deletePartnerCampaign(req.scope, partnerId, id, coupons)
  res.status(200).json({ id, object: "campaign", deleted: true })
}
