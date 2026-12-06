/**
 * @route POST /admin/purchase-bills/:id/cancel-link — switch off a bill's unpaid PayU link (#2753)
 * @scope admin
 *
 * For a link nobody used, or one asking for an amount that is no longer right.
 * The producer's next "Pay" mints a fresh link for what is due then. Money
 * PayU confirms on the old link is still recorded (the webhook never drops it).
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { cancelOpenBillPayment } from "../../../../../workflows/inventory_orders/purchase-bill"
import { readPurchaseBill } from "../../../../partners/purchase-bills/lib/read-bill"
import type { AdminCancelBillLinkReq } from "../../../estimate-jobs/validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminCancelBillLinkReq>, res: MedusaResponse) => {
  const before = await readPurchaseBill(req.scope, null, req.params.id)
  if (!before) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bill not found")
  const out = await cancelOpenBillPayment(
    req.scope,
    req.params.id,
    `admin: ${req.validatedBody.reason}`,
    req.validatedBody.payment_id
  )
  if (!out) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bill has no unpaid payment link open")
  }
  res.json({ cancelled: out, bill: await readPurchaseBill(req.scope, null, req.params.id) })
}
