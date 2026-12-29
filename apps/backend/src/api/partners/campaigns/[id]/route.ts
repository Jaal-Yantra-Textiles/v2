import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { deleteCampaignsWorkflow, updateCampaignsWorkflow } from "@medusajs/medusa/core-flows"

import { assertPartnerOwnsCampaign, readPartnerCampaigns } from "../../../../lib/partner-campaigns"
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
  await updateCampaignsWorkflow(req.scope).run({
    // The id goes last: core's update schema is not strict about extra keys.
    input: { campaignsData: [{ ...rest, id: req.params.id }], additional_data },
  })
  await respond(req, res, partnerId)
}

export const DELETE = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { id } = req.params
  await assertPartnerOwnsCampaign(req.scope, partnerIdOf(req), id)
  await deleteCampaignsWorkflow(req.scope).run({ input: { ids: [id] } })
  res.status(200).json({ id, object: "campaign", deleted: true })
}
