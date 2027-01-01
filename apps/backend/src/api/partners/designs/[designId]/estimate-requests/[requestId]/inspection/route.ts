/**
 * @route GET  /partners/designs/:designId/estimate-requests/:requestId/inspection
 *   — is JYT's paid inspection on, can it still change, and what it costs with
 *   each maker's price.
 * @route POST same — switch it on or off, until a price is accepted.
 * @scope partner (design OWNER, their own request)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { readRequestInspection, setRequestInspection } from "../../../../../../../lib/jyt-inspection"
import { assertPartnerOwnsDesign } from "../../../../helpers"
import type { PartnerSetInspectionReq } from "../../validators"

type Req<T = unknown> = AuthenticatedMedusaRequest<T> & { params: { designId: string; requestId: string } }

const requestOf = async (req: Req<any>) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  return { producer_partner_id: partner.id, design_id: design.id, inquiry_id: req.params.requestId }
}

export const GET = async (req: Req, res: MedusaResponse) => {
  res.json({ inspection: await readRequestInspection(req.scope, await requestOf(req)) })
}

export const POST = async (req: Req<PartnerSetInspectionReq>, res: MedusaResponse) => {
  const request = await requestOf(req)
  await setRequestInspection(req.scope, { ...request, wanted: req.validatedBody.wanted })
  res.json({ inspection: await readRequestInspection(req.scope, request) })
}
