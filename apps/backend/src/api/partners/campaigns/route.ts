import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { createCampaignsWorkflow, deleteCampaignsWorkflow } from "@medusajs/medusa/core-flows"

import { storeCampaignIdentifier, withPlainIdentifiers } from "../../../lib/partner-campaign-identifier"
import {
  linkCampaignToPartner,
  listPartnerCampaignIds,
  readPartnerCampaigns,
} from "../../../lib/partner-campaigns"
import { partnerIdOf } from "../promotions/helpers"

/** GET /partners/campaigns: the partner's own campaigns, in admin's shape. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partnerId = partnerIdOf(req)
  const { take = 50, skip = 0 } = (req.queryConfig?.pagination || {}) as any
  const ids = await listPartnerCampaignIds(req.scope, partnerId)
  if (!ids.length) return res.json({ campaigns: [], count: 0, offset: skip, limit: take })

  const { campaigns, metadata } = await readPartnerCampaigns(req.scope, partnerId, {
    ids,
    fields: req.queryConfig.fields,
    filters: req.filterableFields as any,
    pagination: req.queryConfig.pagination,
  })
  res.json({
    campaigns,
    count: metadata?.count ?? campaigns.length,
    offset: metadata?.skip ?? skip,
    limit: metadata?.take ?? take,
  })
}

/** POST /partners/campaigns: create a campaign that belongs to this partner. */
export const POST = async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
  const partnerId = partnerIdOf(req)
  const { additional_data, ...rest } = req.validatedBody as any
  const { result } = await withPlainIdentifiers(partnerId, () =>
    createCampaignsWorkflow(req.scope).run({
      input: { campaignsData: [storeCampaignIdentifier(partnerId, rest)], additional_data },
    })
  )
  const id = (result as any[])[0].id as string

  // An unlinked campaign belongs to no one, so undo the create if the link fails.
  try {
    await linkCampaignToPartner(req.scope, partnerId, id)
  } catch (e) {
    await deleteCampaignsWorkflow(req.scope).run({ input: { ids: [id] } })
    throw e
  }

  const { campaigns } = await readPartnerCampaigns(req.scope, partnerId, { ids: [id], fields: req.queryConfig.fields })
  res.status(200).json({ campaign: campaigns[0] })
}
