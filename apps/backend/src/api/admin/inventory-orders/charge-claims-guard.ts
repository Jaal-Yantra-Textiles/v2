import type { MedusaRequest } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  orderPayableCeiling,
  type OrderCharge,
} from "../../../modules/inventory_orders/lib/order-charges"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { foldInventoryOrderClaims } from "../../../workflows/payment_submissions/lib/run-claims"

/**
 * The one rule every charge write shares (#2315): a change may not drop an
 * order's payable ceiling BELOW what live payouts already claim on it.
 *
 * Used by the correct/remove route and the add route. Adding a discount or
 * adjustment lowers the ceiling just as editing or removing a tax does, and
 * until this was shared the add route let it through unchecked.
 */

/** What live payouts already claim on this order. Rejected ones release theirs. */
export const claimedOnInventoryOrder = async (
  req: MedusaRequest,
  orderId: string
): Promise<number> => {
  const submissions: any = req.scope.resolve(PAYMENT_SUBMISSIONS_MODULE)
  const items = (await submissions.listPaymentSubmissionItems({
    inventory_order_id: orderId,
  })) as any[]
  const submissionIds = [
    ...new Set(items.map((i) => i.submission_id).filter(Boolean)),
  ]
  const statusById = new Map<string, string>(
    submissionIds.length
      ? (
          (await submissions.listPaymentSubmissions({
            id: submissionIds,
          })) as any[]
        ).map((s) => [String(s.id), String(s.status)])
      : []
  )
  const folded = foldInventoryOrderClaims(
    items.map((i) => ({
      submission_id: i.submission_id,
      submission_status: statusById.get(String(i.submission_id)) ?? null,
      production_run_ids: null,
      inventory_order_id: i.inventory_order_id,
      amount: i.amount,
    })) as any
  )
  return folded.get(orderId)?.claimed_total ?? 0
}

export const assertCeilingCoversClaims = async (
  req: MedusaRequest,
  order: any,
  nextCharges: OrderCharge[]
): Promise<number> => {
  const nextCeiling = orderPayableCeiling(order, nextCharges)
  const claimed = await claimedOnInventoryOrder(req, order.id)
  if (claimed > nextCeiling + 0.005) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This change would make inventory order ${order.id} worth ${nextCeiling}, but live payouts ` +
        `already claim ${claimed} against it. Reject or reduce the payout first.`
    )
  }
  return nextCeiling
}
