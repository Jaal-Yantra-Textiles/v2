/**
 * @route GET /partners/designs/:designId/estimate-requests/:requestId/courier-estimate — who pays the courier, and about what
 * @scope partner (design OWNER)
 *
 * Query: response_id (the maker's estimate).
 * Asked apart from the prices, so a slow courier never delays them.
 * Success: 200 -> { courier: { who_pays, amount, currency_code, days, text, own_courier_text } }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { courierTerms, estimateCourier, inspectionTrip, producerPaysCourier } from "../../../../../../../lib/courier-terms"
import { DESIGN_INQUIRY_MODULE } from "../../../../../../../modules/design_inquiry"
import { assertPartnerOwnsDesign } from "../../../../helpers"

const Query = z.object({ response_id: z.string().min(1) })

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { partner, design } = await assertPartnerOwnsDesign(req, req.params.designId)
  const parsed = Query.safeParse(req.query ?? {})
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "))
  }
  const [request] = await (req.scope.resolve(DESIGN_INQUIRY_MODULE) as any).listDesignInquiries(
    { id: req.params.requestId, design_id: design.id, requested_by_partner_id: partner.id, kind: "estimate" },
    { take: 1 }
  )
  if (!request) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Estimate request not found")
  const estimate = await estimateCourier(req.scope, {
    producer_partner_id: partner.id,
    inquiry_id: request.id,
    response_id: parsed.data.response_id,
  })
  res.json({ courier: courierTerms(producerPaysCourier(), estimate, inspectionTrip(request)) })
}
