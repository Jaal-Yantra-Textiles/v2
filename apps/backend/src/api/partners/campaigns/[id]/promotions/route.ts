import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { addOrRemoveCampaignPromotionsWorkflow } from "@medusajs/medusa/core-flows"

import {
  assertCampaignPromotions,
  assertPartnerOwnsCampaign,
  readPartnerCampaigns,
} from "../../../../../lib/partner-campaigns"
import { partnerIdOf } from "../../../promotions/helpers"

/** POST /partners/campaigns/:id/promotions: put the partner's coupons in, or take them out. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const partnerId = partnerIdOf(req)
  const { id } = req.params
  await assertPartnerOwnsCampaign(req.scope, partnerId, id)
  const { add, remove } = req.validatedBody as { add?: string[]; remove?: string[] }
  await assertCampaignPromotions(req.scope, partnerId, [...(add ?? []), ...(remove ?? [])])

  await addOrRemoveCampaignPromotionsWorkflow(req.scope).run({ input: { id, add, remove } })
  const { campaigns } = await readPartnerCampaigns(req.scope, partnerId, { ids: [id], fields: req.queryConfig.fields })
  res.status(200).json({ campaign: campaigns[0] })
}
