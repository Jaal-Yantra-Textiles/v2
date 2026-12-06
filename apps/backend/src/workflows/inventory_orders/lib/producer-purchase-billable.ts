import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { orderPayableCeiling } from "../../../modules/inventory_orders/lib/order-charges"
import { orderBillableLimit } from "../../../modules/inventory_orders/lib/payment-terms"
import { valueInventoryOrderByReceipts } from "../../payment_submissions/lib/inventory-order-value"

/**
 * #2732 S1c — the supplier's direct "submit payment" on an inventory order
 * must not bypass our quality check on a PRODUCER's purchase.
 *
 * Our own orders are untouched (returns without reading anything more). For a
 * producer's purchase: the request plus every live payment already on the
 * order may not exceed what `orderBillableLimit` allows — the same function
 * the payable list and the payment-submission guard use.
 */
export async function assertProducerPurchaseBillable(scope: any, orderId: string, amount: number): Promise<void> {
  const query: any = scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "inventory_orders",
    fields: [
      "id",
      "total_price",
      "payment_terms",
      "advance_percent",
      "is_sample",
      "buyer_partner_id",
      "quality_checks.result",
      "quality_checks.outcome",
      "quality_checks.credit_amount",
      "quality_checks.created_at",
      "charges.type",
      "charges.amount",
      "orderlines.id",
      "orderlines.quantity",
      "orderlines.price",
      "orderlines.extra_cost",
      "orderlines.line_fulfillments.quantity_delta",
      "internal_payments.amount",
      "internal_payments.status",
    ],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order?.buyer_partner_id) return

  const ceiling = orderPayableCeiling(order, order.charges ?? [])
  const received = valueInventoryOrderByReceipts(order.orderlines ?? []).received_quantity
  const { limit, basis } = orderBillableLimit(order, ceiling, received)
  const payments = Array.isArray(order.internal_payments) ? order.internal_payments : order.internal_payments ? [order.internal_payments] : []
  const already = payments
    .filter((p: any) => p && !["Cancelled", "Rejected", "Failed"].includes(String(p.status)))
    .reduce((s: number, p: any) => s + (Number(p.amount) || 0), 0)

  if (already + amount > limit + 0.005) {
    const why =
      basis === "awaiting_receipt"
        ? "the goods have not been received yet"
        : basis === "awaiting_quality_check"
          ? "JYT has not finished the quality check yet"
          : basis === "quality_failed"
            ? "the goods failed our quality check and are going back"
            : `only ${Math.max(0, Math.round((limit - already) * 100) / 100)} is left to bill`
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `This order was bought by a partner through JYT, and it can't be billed for ${amount} yet: ${why}.`
    )
  }
}
