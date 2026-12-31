/**
 * @route POST /partners/designs/:designId/estimate-requests/:requestId/fabric
 *   — the producer picks which of the request's fabrics the sample is made
 *   from. They may pick again until they pay; a price they already accepted is
 *   then taken back (`accept_again`), because it was for the other fabric.
 * @scope partner (design OWNER)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { listEstimateRequests } from "../../../../../../../lib/producer-estimate-requests"
import { pickSampleFabric } from "../../../../../../../lib/sample-fabric-pick"
import { assertPartnerOwnsDesign } from "../../../../helpers"
import type { PartnerPickSampleFabricReq } from "../../validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerPickSampleFabricReq> & { params: { designId: string; requestId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const { accept_again } = await pickSampleFabric(req.scope, {
    producer_partner_id: partner.id,
    design_id: design.id,
    inquiry_id: req.params.requestId,
    inventory_item_id: req.validatedBody.inventory_item_id,
  })
  const [estimate_request] = await listEstimateRequests(req.scope, design.id, partner.id, [req.params.requestId])
  res.json({ estimate_request, accept_again })
}
