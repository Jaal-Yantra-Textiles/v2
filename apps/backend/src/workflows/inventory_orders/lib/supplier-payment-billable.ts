import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import SubmissionPaymentLink from "../../../links/submission-payment-link"
import {
  orderBillableLimit,
  type OrderPaymentTerms,
} from "../../../modules/inventory_orders/lib/payment-terms"
import { orderPayableCeiling } from "../../../modules/inventory_orders/lib/order-charges"
import { PAYMENT_SUBMISSIONS_MODULE } from "../../../modules/payment_submissions"
import { INVENTORY_ORDER_LIMIT_FIELDS } from "../../payment_submissions/lib/inventory-claim-guard"
import {
  valueInventoryOrderByReceipts,
  type InventoryOrderLineForValue,
} from "../../payment_submissions/lib/inventory-order-value"
import { listPartnerClaims } from "../../payment_submissions/lib/run-claims"

const round = (value: number): number => Math.round(value * 100) / 100

/** These never moved money and hold nothing. */
const DEAD_PAYMENT = new Set(["Cancelled", "Rejected", "Failed"])

/**
 * PURE: why the supplier may not ask for `amount` now, or null when they may
 * (founder, 2026-12-29, #1712: "submit payment" follows the claim limit; an
 * agreed advance can still be asked for before delivery).
 *
 * `used` is everything already asked for on the order, through either door.
 */
export function supplierPaymentRefusal(
  order: OrderPaymentTerms & { orderlines?: InventoryOrderLineForValue[] | null },
  amount: number,
  used: number
): string | null {
  const ceiling = orderPayableCeiling(order, order.charges)
  // An order with no readable total has no limit, the same as a payout claim.
  if (!(ceiling > 0) && !order.buyer_partner_id) return null

  const received = valueInventoryOrderByReceipts(order.orderlines ?? [])
  const { limit, basis, advance_percent } = orderBillableLimit(order, received)
  if (used + amount <= limit + 0.005) return null

  const left = round(Math.max(0, limit - used))
  const why =
    basis === "awaiting_receipt"
      ? order.buyer_partner_id
        ? "the goods have not been received yet"
        : "the goods have not been received yet and no advance was agreed"
      : basis === "awaiting_quality_check"
        ? "JYT has not finished the quality check yet"
        : basis === "quality_failed"
          ? "the goods failed our quality check and are going back"
          : basis === "advance"
            ? `the goods have not been received yet and the agreed ${advance_percent}% advance is ${limit}`
            : limit < ceiling
              ? `the goods received so far allow ${limit} of ${ceiling}`
              : `the order is worth ${ceiling}`
  return (
    `You can ask for at most ${left} on this order now: ${why}` +
    (used > 0 ? `, and ${round(used)} has already been asked for or paid` : "") +
    `. This request is for ${amount}.`
  )
}

/**
 * The supplier's direct "submit payment" on an inventory order, held to the
 * same limit as a payout claim. Call it inside the partner's claim lock.
 *
 * Counts both doors, so the same goods cannot be asked for once through a
 * payout and again here. A payment a person LINKED to a payout that bills this
 * order is already inside that payout's claim and is not counted twice; an
 * unlinked payment is separate money, because nobody has said otherwise.
 */
export async function assertSupplierPaymentBillable(
  scope: any,
  input: { partner_id: string; order_id: string; amount: number }
): Promise<void> {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      ...INVENTORY_ORDER_LIMIT_FIELDS,
      "internal_payments.id",
      "internal_payments.amount",
      "internal_payments.status",
    ],
    filters: { id: input.order_id },
  })
  const order = data?.[0]
  if (!order) return

  const { inventoryOrders } = await listPartnerClaims(
    scope.resolve(PAYMENT_SUBMISSIONS_MODULE),
    input.partner_id
  )
  const claim = inventoryOrders.get(input.order_id)
  const submissionIds = (claim?.claims ?? []).map((c) => c.submission_id).filter(Boolean)

  const insideClaim = new Set<string>()
  if (submissionIds.length) {
    const { data: links } = await query.graph({
      entity: SubmissionPaymentLink.entryPoint,
      fields: ["payment_submission_id", "internal_payments_id"],
      filters: { payment_submission_id: submissionIds },
    })
    for (const link of links ?? []) insideClaim.add(String(link.internal_payments_id))
  }

  const direct = [order.internal_payments ?? []]
    .flat()
    .filter((p: any) => p && !DEAD_PAYMENT.has(String(p.status)) && !insideClaim.has(String(p.id)))
    .reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0)

  const refusal = supplierPaymentRefusal(
    order,
    input.amount,
    (claim?.claimed_total ?? 0) + direct
  )
  if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)
}
