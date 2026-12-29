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

type LimitedOrder = OrderPaymentTerms & { orderlines?: InventoryOrderLineForValue[] | null }

/**
 * PURE: how much of the order may still be asked for, and what set the limit.
 * Null when the order has no readable total: it has no limit, the same as a
 * payout claim. The guard and the figure the portal shows both come from here.
 */
const supplierPaymentRoom = (order: LimitedOrder, used: number) => {
  const ceiling = orderPayableCeiling(order, order.charges)
  if (!(ceiling > 0) && !order.buyer_partner_id) return null
  const terms = orderBillableLimit(order, valueInventoryOrderByReceipts(order.orderlines ?? []))
  return { ...terms, ceiling, left: round(Math.max(0, terms.limit - used)) }
}

/** What the supplier's "submit payment" form shows: the figure, and why when it is nothing. */
export type SupplierPaymentAllowance = {
  /** Null: the order has no price to limit by. */
  allowed_now: number | null
  /** Already asked for or paid, through a payout or directly. */
  used: number
  reason: "awaiting_receipt" | "awaiting_quality_check" | "quality_failed" | "all_asked" | "settled" | null
}

/** PURE: see SupplierPaymentAllowance. */
export function supplierPaymentAllowance(order: LimitedOrder, used: number): SupplierPaymentAllowance {
  const room = supplierPaymentRoom(order, used)
  if (!room) return { allowed_now: null, used: round(used), reason: null }
  const reason =
    room.left > 0
      ? null
      : room.basis === "awaiting_receipt" || room.basis === "awaiting_quality_check" || room.basis === "quality_failed"
        ? room.basis
        : room.limit < room.ceiling
          ? "all_asked"
          : "settled"
  return { allowed_now: room.left, used: round(used), reason }
}

/**
 * PURE: why the supplier may not ask for `amount` now, or null when they may
 * (founder, 2026-12-29, #1712: "submit payment" follows the claim limit; an
 * agreed advance can still be asked for before delivery).
 *
 * `used` is everything already asked for on the order, through either door.
 */
export function supplierPaymentRefusal(
  order: LimitedOrder,
  amount: number,
  used: number
): string | null {
  const room = supplierPaymentRoom(order, used)
  if (!room) return null

  const { limit, basis, advance_percent, ceiling, left } = room
  if (used + amount <= limit + 0.005) return null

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
 * The order with what its limit needs, and everything already asked for on it.
 *
 * Counts both doors, so the same goods cannot be asked for once through a
 * payout and again here. A payment a person LINKED to a payout that bills this
 * order is already inside that payout's claim and is not counted twice; an
 * unlinked payment is separate money, because nobody has said otherwise.
 */
async function readSupplierPaymentUse(
  scope: any,
  input: { partner_id: string; order_id: string }
): Promise<{ order: LimitedOrder; used: number } | null> {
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
  if (!order) return null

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

  return { order, used: (claim?.claimed_total ?? 0) + direct }
}

/**
 * The supplier's direct "submit payment" on an inventory order, held to the
 * same limit as a payout claim. Call it inside the partner's claim lock.
 */
export async function assertSupplierPaymentBillable(
  scope: any,
  input: { partner_id: string; order_id: string; amount: number }
): Promise<void> {
  const read = await readSupplierPaymentUse(scope, input)
  if (!read) return
  const refusal = supplierPaymentRefusal(read.order, input.amount, read.used)
  if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)
}

/** The same answer as a figure, for the order read. */
export async function readSupplierPaymentAllowance(
  scope: any,
  input: { partner_id: string; order_id: string }
): Promise<SupplierPaymentAllowance | null> {
  const read = await readSupplierPaymentUse(scope, input)
  return read ? supplierPaymentAllowance(read.order, read.used) : null
}
