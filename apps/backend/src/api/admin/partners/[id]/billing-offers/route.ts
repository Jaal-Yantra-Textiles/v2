import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { grantPartnerBillingOfferWorkflow } from "../../../../../workflows/partner-billing/grant-partner-billing-offer"

/**
 * POST /admin/partners/:id/billing-offers — grant an offer the next monthly
 * bills consume (#2732). Body is validated in middlewares.ts.
 */
export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const body = (req.validatedBody ?? req.body ?? {}) as any
  const { result } = await grantPartnerBillingOfferWorkflow(req.scope).run({
    input: {
      partner_id: String(req.params.id),
      kind: body.kind,
      value: Number(body.value),
      bills: body.bills ?? null,
      reason: body.reason,
      source: "admin",
      expires_at: body.expires_at ?? null,
      once_key: body.once_key ?? null,
    },
  })
  res.status(result.created ? 201 : 200).json({ offer: result.offer, created: result.created })
}
