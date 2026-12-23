/**
 * @route POST /admin/purchase-bills/:id/waive — let a producer's bill step go without money
 * @scope admin
 *
 * Founder, 2026-12-23. The bill stays; the step that was due is recorded as
 * waived, with who and why. Then the bill moves as if that step was paid:
 * purchases go to suppliers and a maker's job goes out. `preview: true` shows
 * the step and changes nothing. See `lib/payments/waive-bill-step.ts`.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { waiveNextBillStep } from "../../../../../lib/payments/waive-bill-step"
import { readPurchaseBill } from "../../../../partners/purchase-bills/lib/read-bill"
import type { AdminWaiveBillStepReq } from "../../../estimate-jobs/validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminWaiveBillStepReq>, res: MedusaResponse) => {
  const out = await waiveNextBillStep(req.scope, {
    bill_id: req.params.id,
    reason: req.validatedBody.reason,
    by: req.auth_context?.actor_id ?? null,
    preview: req.validatedBody.preview === true,
    whole: req.validatedBody.whole === true,
  })
  res.json({ waived: out, bill: await readPurchaseBill(req.scope, null, req.params.id) })
}
