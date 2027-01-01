import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createOrderPaymentCollectionWorkflow } from "@medusajs/medusa/core-flows"

import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { sendNotificationEmailWorkflow } from "../../workflows/email/workflows/send-notification-email"
import { formatMoneyFor } from "../../workflows/email/workflows/order-confirmation-email-lib"
import { balancePayUrlFor } from "./balance-collection"
import { ORDER_PAYMENT_LINK_TEMPLATE } from "./order-payment-link"

const cents = (n: number) => Math.round(Number(n) * 100)

export type ShortBalanceRemainder = {
  owed: number
  currency_code: string | null
  payment_collection_id: string
  pay_url: string
  /** The buyer was emailed the link now (false: already sent, or no email). */
  emailed: boolean
  to: string | null
}

/**
 * PURE: what is still owed after a balance was charged short, or null when
 * nothing is.
 */
export const shortBalanceOwed = (expected: number, captured: number): number | null => {
  const owed = (cents(expected) - cents(captured)) / 100
  return cents(captured) > 0 && cents(owed) > 0 ? owed : null
}

/**
 * A balance charged short (#3097): ask the buyer for the rest, automatically
 * (founder 2026-12-28).
 *
 * 1. Raise a payment collection for exactly what is still owed, on the order.
 *    Core's order ledger already counts the short capture at its FULL amount
 *    (that is the #3097 bug), so `pending_difference` reads 0 and the usual
 *    balance workflow would refuse; the collection is created directly, which
 *    core's own `createOrderPaymentCollectionWorkflow` allows.
 * 2. Move the schedule's balance to what is still owed — the same move a
 *    part-paid balance makes on resync (#5005) — so the buyer's balance page
 *    charges the remainder and the reconcile settles against it.
 * 3. Email the buyer the link, through the store's own `order-payment-link`
 *    template.
 *
 * Once only: it runs under a lock per schedule and does nothing when the
 * schedule no longer asks for `expected` (an earlier run already moved it). A
 * second short charge on the remainder asks again for the new, smaller rest.
 */
export async function collectShortBalanceRemainder(
  container: any,
  input: { schedule_id: string; order_id: string; expected: number; captured: number }
): Promise<ShortBalanceRemainder | null> {
  const owed = shortBalanceOwed(input.expected, input.captured)
  if (owed === null) return null

  const locking: any = container.resolve(Modules.LOCKING)
  return locking.execute(`balance-remainder:${input.schedule_id}`, async () => {
    const schedules: any = container.resolve(PAYMENT_SCHEDULE_MODULE)
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    const schedule: any = await schedules.retrievePaymentSchedule(input.schedule_id)
    // Already moved by an earlier run (or paid, or waived): nothing to ask.
    if (schedule.balance_status !== "due" || cents(schedule.balance_amount) !== cents(input.expected)) {
      return null
    }

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const { data } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "email",
        "currency_code",
        "shipping_address.first_name",
        "billing_address.first_name",
        "items.title",
        "items.variant_title",
        "items.quantity",
        "payment_collections.id",
        "payment_collections.amount",
        "payment_collections.status",
      ],
      filters: { id: input.order_id },
    })
    const order: any = data?.[0]
    if (!order) return null

    // A collection for exactly the rest may already exist (a run that died
    // after creating it): use it rather than leave the buyer two.
    let collectionId: string | null =
      ((order.payment_collections ?? []) as any[]).find(
        (c) => c?.status !== "completed" && c?.status !== "canceled" && cents(c?.amount) === cents(owed)
      )?.id ?? null
    if (!collectionId) {
      const { result }: any = await createOrderPaymentCollectionWorkflow(container).run({
        input: { order_id: order.id, amount: owed },
      })
      collectionId = (Array.isArray(result) ? result[0]?.id : result?.id) ?? null
    }
    if (!collectionId) return null

    await schedules.updatePaymentSchedules({ id: schedule.id, balance_amount: owed })
    logger?.info?.(
      `[balance] schedule=${schedule.id} order=${order.id} short: balance ${input.expected} → ${owed} still owed (collection ${collectionId})`
    )

    const payUrl = balancePayUrlFor({ ...schedule, balance_amount: owed }) as string
    const money = formatMoneyFor(order.currency_code)
    let emailed = false
    if (order.email) {
      try {
        await sendNotificationEmailWorkflow(container).run({
          input: {
            to: order.email,
            template: ORDER_PAYMENT_LINK_TEMPLATE,
            data: {
              customer_first_name:
                order.shipping_address?.first_name || order.billing_address?.first_name || "there",
              order_display_id: order.display_id ? `#${order.display_id}` : order.id,
              amount_due: money(owed),
              pay_url: payUrl,
              items: (order.items || []).map((i: any) => ({
                title: i?.title || "Item",
                variant_title: i?.variant_title || null,
                quantity: i?.quantity ?? 1,
              })),
              current_year: String(new Date().getFullYear()),
            },
          } as any,
        })
        emailed = true
      } catch (e: any) {
        logger?.warn?.(`[balance] remainder link email failed for ${schedule.id}: ${e?.message ?? e}`)
      }
    }

    return {
      owed,
      currency_code: order.currency_code ?? schedule.currency_code ?? null,
      payment_collection_id: collectionId,
      pay_url: payUrl,
      emailed,
      to: order.email ?? null,
    }
  })
}
