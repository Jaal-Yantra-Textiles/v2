/**
 * POST /store/payment-schedules/:id/prepare-balance — everything the shop's
 * balance page (`cicilabel.com/pay/balance/:id`) needs, in one call.
 *
 * The shop-side twin of `GET /stripe/pay/balance/:id`: same schedule, same
 * collection, same Stripe session, so the buyer pays on the shop they bought
 * from instead of on our API hostname. The backend page stays up for links
 * already sent.
 *
 * Order of work, as on the backend page:
 * 1. Reconcile first. The payment module emits no events, so a buyer returning
 *    from Stripe is the earliest moment we learn the balance landed.
 * 2. paid / waived / not_due answer without touching Stripe.
 * 3. due: find the balance collection and make sure its Stripe session is for
 *    the current amount.
 *
 * POST because step 3 can mint a PaymentIntent (a GET would be hit by link
 * previewers). The schedule id is the credential, as on every payment link;
 * the order summary is limited to what the buyer's own emails already show.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { PAYMENT_SCHEDULE_MODULE } from "../../../../../modules/payment_schedule"
import { pickBalanceCollection } from "../../../../../lib/payments/balance-collection"
import { ensureStripeSessionForCollection } from "../../../../../lib/payments/ensure-stripe-session"
import { reconcileBalanceForSchedule } from "../../../../../lib/payments/reconcile-balance"
import { summariseOrder } from "../../../payment-collections/[id]/prepare/route"

export type BalancePageState = "pay" | "paid" | "waived" | "not_due" | "unavailable"

/** PURE: what the page should show for a schedule's balance status. */
export const balancePageStateFor = (status: string | null | undefined): BalancePageState =>
  status === "paid"
    ? "paid"
    : status === "waived"
      ? "waived"
      : status === "due"
        ? "pay"
        : "not_due"

const ORDER_FIELDS = [
  "id",
  "display_id",
  "currency_code",
  "email",
  "created_at",
  "total",
  "item_total",
  "summary",
  "items.id",
  "items.title",
  "items.variant_title",
  "items.thumbnail",
  "items.quantity",
  "items.unit_price",
  "items.total",
  "payment_collections.id",
  "payment_collections.amount",
  "payment_collections.status",
  "payment_collections.currency_code",
]

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const scheduleId = req.params.id

  let schedule: any = null
  try {
    const schedules: any = req.scope.resolve(PAYMENT_SCHEDULE_MODULE)
    schedule = await schedules.retrievePaymentSchedule(scheduleId)
  } catch {
    schedule = null
  }
  if (!schedule) {
    res.status(404).json({ message: "This payment link is not valid." })
    return
  }

  try {
    const rec = await reconcileBalanceForSchedule(req.scope, scheduleId)
    if (rec.marked_paid) schedule = { ...schedule, balance_status: "paid" }
  } catch (e: any) {
    // Best effort: the maintenance sweep is the backstop.
    logger?.warn?.(`[balance-prepare] reconcile failed: ${e?.message ?? e}`)
  }

  let order: any = null
  if (schedule.order_id) {
    const { data } = await query
      .graph({ entity: "order", filters: { id: schedule.order_id }, fields: ORDER_FIELDS })
      .catch(() => ({ data: [] }))
    order = data?.[0] ?? null
  }

  const base = {
    balance: {
      schedule_id: schedule.id,
      status: schedule.balance_status ?? null,
      amount: Number(schedule.balance_amount) || 0,
      deposit_amount: Number(schedule.deposit_amount) || 0,
      total_due: Number(schedule.total_due) || 0,
      currency_code: schedule.currency_code ?? order?.currency_code ?? null,
    },
    order: summariseOrder(order),
  }

  let state = balancePageStateFor(schedule.balance_status)
  if (state !== "pay") {
    res.status(200).json({ ...base, state, payment_session: null })
    return
  }

  let collection: any = pickBalanceCollection(order?.payment_collections, schedule.balance_amount)
  let session: any = null
  if (collection?.id) {
    const ensured = await ensureStripeSessionForCollection(req.scope, collection.id)
    collection = ensured.collection ?? collection
    session = ensured.session
  }
  const clientSecret = (session?.data as any)?.client_secret ?? null
  if (!collection || !clientSecret) {
    logger?.error?.(
      `[balance-prepare] cannot pay schedule=${scheduleId} collection=${
        collection?.id ?? "none"
      } client_secret=${clientSecret ? "yes" : "no"}`
    )
    state = "unavailable"
  }

  res.status(200).json({
    ...base,
    state,
    // The collection's amount is what Stripe charges; show that one.
    balance: {
      ...base.balance,
      amount: collection ? Number(collection.amount) || base.balance.amount : base.balance.amount,
      currency_code: collection?.currency_code ?? base.balance.currency_code,
    },
    payment_session: clientSecret
      ? {
          id: session.id,
          provider_id: session.provider_id,
          client_secret: clientSecret,
          // A Stripe Connect direct charge: Stripe.js must load with it.
          connect_account_id: (session.data as any)?.connect_account_id ?? null,
        }
      : null,
  })
}
