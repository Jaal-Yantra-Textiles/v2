import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import InventoryOrdersInternalPaymentsLink from "../links/inventory-orders-internal-payments"
import SubmissionPaymentLink from "../links/submission-payment-link"

/**
 * What each recorded payment was paid in. The payment row has no currency of
 * its own, so it is read from what the payment is for: the payout it settles,
 * else the inventory order it was asked against. A payment tied to neither, or
 * to records that disagree, has no entry: say nothing rather than guess rupees.
 */
export async function paymentCurrencies(
  container: any,
  paymentIds: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!paymentIds.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const filters = { internal_payments_id: paymentIds }
  const [orders, payouts] = await Promise.all([
    query.graph({
      entity: InventoryOrdersInternalPaymentsLink.entryPoint,
      fields: ["internal_payments_id", "inventory_orders.currency_code"],
      filters,
    }),
    query.graph({
      entity: SubmissionPaymentLink.entryPoint,
      fields: ["internal_payments_id", "payment_submission.currency"],
      filters,
    }),
  ])
  const collect = (rows: any[], read: (row: any) => string | null | undefined) => {
    const found = new Map<string, Set<string>>()
    for (const row of rows ?? []) {
      const code = read(row)?.trim().toLowerCase()
      if (!code) continue
      const set = found.get(row.internal_payments_id) ?? new Set<string>()
      found.set(row.internal_payments_id, set.add(code))
    }
    return found
  }
  const byOrder = collect(orders.data, (r) => r.inventory_orders?.currency_code)
  const byPayout = collect(payouts.data, (r) => r.payment_submission?.currency)
  for (const id of paymentIds) {
    const codes = byPayout.get(id) ?? byOrder.get(id)
    if (codes?.size === 1) out.set(id, [...codes][0])
  }
  return out
}
