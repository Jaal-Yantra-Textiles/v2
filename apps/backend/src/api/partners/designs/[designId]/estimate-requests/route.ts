/**
 * @route POST /partners/designs/:designId/estimate-requests — #2753 S2c: a
 *   producer asks 1..5 makers to price their design.
 * @route GET  /partners/designs/:designId/estimate-requests — the producer's
 *   requests for this design, each maker's answer side by side.
 * @scope partner (design OWNER; producer plan enforced in the workflow)
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { askedFabricMode } from "../../../../../modules/design_inquiry/lib/fabric-options"
import { listEstimateRequests } from "../../../../../lib/producer-estimate-requests"
import { createEstimateRequestWorkflow } from "../../../../../workflows/design-inquiries/create-estimate-request"
import { assertPartnerOwnsDesign } from "../../helpers"
import type { PartnerCreateEstimateRequestReq } from "./validators"

export const POST = async (
  req: AuthenticatedMedusaRequest<PartnerCreateEstimateRequestReq> & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const body = req.validatedBody

  const { result } = await createEstimateRequestWorkflow(req.scope).run({
    input: {
      producer_partner_id: partner.id,
      design_id: design.id,
      design_name: design.name ?? "your design",
      maker_ids: body.maker_ids,
      facets: body.facets,
      note: body.note ?? null,
      reference_media_ids: body.reference_media_ids ?? null,
      after_inquiry_id: body.after_request_id ?? null,
      purpose: body.purpose ?? "production",
      full_quantity: body.full_quantity ?? null,
      jyt_inspection: body.jyt_inspection ?? null,
      fabric_mode: askedFabricMode(body),
      instead_of_response_id: body.instead_of_response_id ?? null,
    },
  })

  const [request] = await listEstimateRequests(req.scope, design.id, partner.id, [result.inquiry.id])
  res.status(201).json({ estimate_request: request, notifications: result.notifications })
}

export const GET = async (
  req: AuthenticatedMedusaRequest & { params: { designId: string } },
  res: MedusaResponse
) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const estimate_requests = await listEstimateRequests(req.scope, design.id, partner.id)
  res.json({ estimate_requests, count: estimate_requests.length })
}
