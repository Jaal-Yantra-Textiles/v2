import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  createOrderPaymentCollectionWorkflow,
  markPaymentCollectionAsPaid,
} from "@medusajs/medusa/core-flows"

import { readAmount } from "../../workflows/email/workflows/order-confirmation-email-lib"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { pickReusableCollection } from "./order-payment-link"

export type MarkOrderPaidResult = {
  preview: boolean
  amount: number
  currency_code: string
  payment_collection_id: string | null
  marked_paid: boolean
}

/**
 * Record that a buyer paid what an order still owes outside the platform
 * (cash, UPI to the seller, a bank transfer). One payment collection for
 * exactly the outstanding amount (reusing an open link for that amount, so
 * the buyer can't later pay it twice), captured through Medusa's manual
 * provider. `preview` reads the amount and writes nothing.
 *
 * Refuses deposit orders: their schedule owns the balance.
 */
export async function markOrderPaid(
  container: MedusaContainer,
  input: { order_id: string; preview?: boolean; captured_by?: string | null }
): Promise<MarkOrderPaidResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    // `total` beside `summary`: without a totals field the summary comes back
    // stored, i.e. PRE-TAX on a just-converted draft (#2856).
    fields: ["id", "currency_code", "is_draft_order", "total", "summary", "payment_collections.id", "payment_collections.status", "payment_collections.amount"],
    filters: { id: input.order_id },
  })
  const order = data?.[0]
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${input.order_id} not found`)
  if (order.is_draft_order) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Turn the draft into an order before recording a payment.")
  }

  try {
    const schedules: any = container.resolve(PAYMENT_SCHEDULE_MODULE)
    if (await schedules?.findByOrderId?.(order.id)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order has a deposit schedule; its balance is collected separately.")
    }
  } catch (e: any) {
    if (e instanceof MedusaError) throw e
  }

  const outstanding = readAmount(order.summary?.pending_difference)
  if (outstanding === null || outstanding <= 0) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This order has nothing left to pay.")
  }

  let collectionId = pickReusableCollection(order.payment_collections, outstanding)?.id ?? null
  const base = { amount: outstanding, currency_code: order.currency_code }
  if (input.preview) {
    return { ...base, preview: true, payment_collection_id: collectionId, marked_paid: false }
  }

  if (!collectionId) {
    const { result }: any = await createOrderPaymentCollectionWorkflow(container).run({
      input: { order_id: order.id, amount: outstanding },
    })
    collectionId = (Array.isArray(result) ? result[0]?.id : result?.id) ?? null
    if (!collectionId) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The payment collection was not created.")
    }
  }

  await markPaymentCollectionAsPaid(container).run({
    input: { payment_collection_id: collectionId, order_id: order.id, captured_by: input.captured_by ?? undefined },
  })
  return { ...base, preview: false, payment_collection_id: collectionId, marked_paid: true }
}
