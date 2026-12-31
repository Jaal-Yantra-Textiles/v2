import { ContainerRegistrationKeys, Modules, PaymentActions } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { processPaymentWorkflow } from "@medusajs/medusa/core-flows"

import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { confirmEnquiryDeposit } from "../buying-requests/deposit"
import { depositForCollection } from "../buying-requests/deposit-lookup"
import { formatMoneyFor, readAmount } from "../../workflows/email/workflows/order-confirmation-email-lib"
import { ORDER_PAYMENT_LINK_TEMPLATE, sendOrderPaymentLinkLocked } from "./order-payment-link"
import {
  OPEN_COLLECTION,
  PAYMENT_LINK_KEY,
  PAYMENT_LINK_LATE_KEY,
  PAYMENT_LINK_REPLACED_KEY,
  sameMoney,
  withOrderLinkLock,
  type ReplacedLink,
  type SentLink,
} from "./order-link-record"

/**
 * An order edit, claim, exchange or return changed what the buyer owes after
 * they were sent a payment link (founder decision, 2026-12-29): the old link
 * stops, and a new one for the new amount goes out through
 * `sendOrderPaymentLink`.
 *
 * Core moves the open collection's amount when the change is confirmed but
 * leaves its payment sessions alone, so a page already open (or a PayU
 * session) still charges the OLD amount. So the old collection is closed and
 * its Stripe intent cancelled; the new link is a new collection.
 *
 * 🔴 The old sessions are KEPT, never deleted. PayU cannot cancel, a provider
 * can be down, and a buyer can pay in the same second: the session row is the
 * only thing that ties that money to this order. `reviewLatePayment` then
 * says what is still owed and tells staff.
 */

type Session = { id: string; provider_id: string; status: string; amount: unknown; data: any }
type Collection = {
  id: string
  status: string
  amount: unknown
  metadata: Record<string, any> | null
  payment_sessions: Session[]
  payments: Array<{ id: string; captured_at: unknown }>
}

export type RefreshReason = "order_edit" | "claim" | "exchange" | "return" | "canceled_change" | "late_payment"

export type RefreshResult = {
  /** none: no shared link, or the amount did not change. */
  outcome: "none" | "sent" | "not_sent" | "nothing_owed"
  replaced: string[]
  error?: string
}

async function readOrder(container: MedusaContainer, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "status",
      "currency_code",
      // `total` makes `summary` recompute with tax (see sendOrderPaymentLink).
      "total",
      "summary",
      "payment_collections.id",
      "payment_collections.status",
      "payment_collections.amount",
      "payment_collections.metadata",
      "payment_collections.payment_sessions.*",
      "payment_collections.payments.id",
      "payment_collections.payments.captured_at",
    ],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order) return null
  return {
    id: order.id as string,
    display_id: order.display_id,
    status: order.status as string,
    currency_code: order.currency_code as string,
    owed: readAmount(order.summary?.pending_difference) ?? 0,
    collections: ((order.payment_collections ?? []) as any[]).filter(Boolean) as Collection[],
  }
}

/** Deposit orders have their own balance link and are never touched here. */
export async function hasSchedule(container: MedusaContainer, orderId: string): Promise<boolean> {
  try {
    const schedules: any = container.resolve(PAYMENT_SCHEDULE_MODULE)
    return Boolean(await schedules.findByOrderId(orderId))
  } catch {
    return false
  }
}

/** The amount in the last email that carried this link (links sent before they were recorded). */
async function emailedAmount(container: MedusaContainer, collectionId: string): Promise<string | null> {
  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const out = await pg.raw(
    `select data->>'amount_due' as amount_due from notification
      where template = ? and data->>'pay_url' like ? and deleted_at is null
      order by created_at desc limit 1`,
    [ORDER_PAYMENT_LINK_TEMPLATE, `%/payment-collection/${collectionId}`]
  )
  return out?.rows?.[0]?.amount_due ?? null
}

/**
 * Was this collection shared with the buyer, and does it ask for something
 * other than `owed`? Null when it was never shared.
 */
async function sharedLink(
  container: MedusaContainer,
  c: Collection,
  owed: number,
  currency: string
): Promise<{ stale: boolean; amount: number | null } | null> {
  const sent = c.metadata?.[PAYMENT_LINK_KEY] as SentLink | undefined
  // A session exists only once somebody opened the link to pay.
  const sessionAmounts = (c.payment_sessions ?? []).map((s) => readAmount(s.amount)).filter((n) => n !== null) as number[]
  if (sent || sessionAmounts.length) {
    const amounts = [...(sent ? [Number(sent.amount)] : []), ...sessionAmounts]
    return { stale: amounts.some((a) => !sameMoney(a, owed)), amount: sessionAmounts[0] ?? Number(sent!.amount) }
  }
  const emailed = await emailedAmount(container, c.id)
  if (emailed === null) return null
  return { stale: emailed !== formatMoneyFor(currency)(owed), amount: null }
}

const isOpen = (c: Collection) => OPEN_COLLECTION.has(c.status) && !(c.payments ?? []).some((p) => p?.captured_at)

/**
 * Stop one session taking money. Never throws: "cannot" means a payment may
 * still arrive on it, and `reviewLatePayment` is what catches that.
 */
export async function stopSession(container: MedusaContainer, s: Pick<Session, "id" | "provider_id" | "data">): Promise<"stopped" | "cannot" | "paid"> {
  if (String(s.provider_id).includes("payu")) return "cannot"
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  // The payment module can only cancel a session by DELETING it, which would
  // orphan a payment already on its way. Its provider service cancels alone.
  const providers: any = (container.resolve(Modules.PAYMENT) as any).paymentProviderService_
  if (!providers) return "cannot"
  try {
    await providers.cancelPayment(s.provider_id, { data: s.data })
  } catch (e: any) {
    logger.warn(`[payment-link] ${s.provider_id} did not cancel session ${s.id}: ${e?.message ?? e}`)
  }
  // Ask what is true now: a cancel can fail quietly, or lose to a payment.
  try {
    const { status } = await providers.getStatus(s.provider_id, { data: s.data })
    if (status === "captured" || status === "authorized") return "paid"
    return status === "canceled" ? "stopped" : "cannot"
  } catch (e: any) {
    logger.warn(`[payment-link] could not read session ${s.id} from ${s.provider_id}: ${e?.message ?? e}`)
    return "cannot"
  }
}

/** Merge into one collection's metadata (an update replaces the whole blob). */
async function stamp(container: MedusaContainer, collectionId: string, patch: Record<string, unknown>, set: object = {}) {
  const payments: any = container.resolve(Modules.PAYMENT)
  const c = await payments.retrievePaymentCollection(collectionId, { select: ["id", "metadata"] })
  await payments.updatePaymentCollections(collectionId, { ...set, metadata: { ...(c.metadata ?? {}), ...patch } })
}

/**
 * An open collection nobody was sent that asks for more than is owed. Core
 * makes one when a payment lands in the middle of an edit: the paid link is
 * already closed, the order has not heard of the money yet, so the edit opens
 * a collection for the whole new total. A cancelled claim or return leaves one
 * behind too.
 */
async function fitUnsharedCollections(
  container: MedusaContainer,
  order: NonNullable<Awaited<ReturnType<typeof readOrder>>>,
  { grow = false } = {}
) {
  const payments: any = container.resolve(Modules.PAYMENT)
  const open = order.collections.filter(isOpen)
  for (const c of open) {
    const [amount, owed] = [Number(readAmount(c.amount)), Math.max(order.owed, 0)]
    // `grow`: cancelling a return makes more owed again. Only the one open collection can carry it.
    if (sameMoney(amount, owed) || (amount < owed && !(grow && open.length === 1))) continue
    if (await sharedLink(container, c, order.owed, order.currency_code)) continue
    await payments.updatePaymentCollections(c.id, order.owed > 0.005 ? { amount: order.owed } : { status: "canceled" })
  }
}

async function replaceLinks(
  container: MedusaContainer,
  orderId: string,
  opts: { reason: RefreshReason; resend: boolean }
): Promise<RefreshResult> {
  const none: RefreshResult = { outcome: "none", replaced: [] }
  let order = await readOrder(container, orderId)
  if (!order || order.status === "canceled" || (await hasSchedule(container, orderId))) return none

  const stale: Array<{ c: Collection; amount: number | null }> = []
  for (const c of order.collections.filter(isOpen)) {
    const link = await sharedLink(container, c, order.owed, order.currency_code)
    if (link?.stale) stale.push({ c, amount: link.amount })
  }
  // A run that died after closing the old link and before sending the new one.
  const unfinished = order.collections.filter(
    (c) => (c.metadata?.[PAYMENT_LINK_REPLACED_KEY] as ReplacedLink | undefined)?.new_link === "pending"
  )
  if (!stale.length && !unfinished.length && !opts.resend) return none

  const at = new Date().toISOString()
  for (const { c, amount } of stale) {
    // Closed first, so the page refuses the link before the provider is asked.
    const replaced: ReplacedLink = { at, reason: opts.reason, new_link: "pending" }
    await stamp(container, c.id, { [PAYMENT_LINK_REPLACED_KEY]: replaced }, {
      status: "canceled",
      // Back to what the link asked for: a late payment then settles THIS
      // collection exactly, instead of leaving it half paid (core cancels the
      // payments of a half-paid collection on the next edit).
      ...(amount !== null ? { amount } : {}),
    })
    for (const s of c.payment_sessions ?? []) {
      if ((await stopSession(container, s)) === "paid") {
        await settleOrderSession(container, s.id).catch(() => null)
      }
    }
  }

  // Money may have landed while the links were being closed.
  if (stale.length) order = (await readOrder(container, orderId)) ?? order
  const closed = [...new Set([...stale.map(({ c }) => c.id), ...unfinished.map((c) => c.id)])]

  // The buyer already holds a link for exactly this amount: do not mail it twice.
  const current = order.collections.some((c) => {
    const link = c.metadata?.[PAYMENT_LINK_KEY] as SentLink | undefined
    return isOpen(c) && Boolean(link?.emailed) && sameMoney(Number(link!.amount), order!.owed)
  })

  let result: RefreshResult
  if (order.owed <= 0.005) {
    result = { outcome: "nothing_owed", replaced: closed }
  } else if (current) {
    result = { outcome: "sent", replaced: closed }
  } else {
    try {
      await sendOrderPaymentLinkLocked(container, { order_id: orderId })
      result = { outcome: "sent", replaced: closed }
    } catch (e: any) {
      const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
      logger.error(`[payment-link] order ${orderId}: the new payment link was not sent: ${e?.message ?? e}`)
      result = { outcome: "not_sent", replaced: closed, error: e?.message ?? String(e) }
    }
  }
  for (const id of closed) {
    await stamp(container, id, {
      [PAYMENT_LINK_REPLACED_KEY]: { at, reason: opts.reason, new_link: result.outcome } satisfies ReplacedLink,
    })
  }
  return result
}

/** After a confirmed change to the order. Safe to run twice: the second run finds nothing to do. */
export const refreshPaymentLink = (
  container: MedusaContainer,
  orderId: string,
  reason: RefreshReason
): Promise<RefreshResult> =>
  withOrderLinkLock(container, orderId, async () => {
    const order = await readOrder(container, orderId)
    if (!order || order.status === "canceled" || (await hasSchedule(container, orderId))) {
      return { outcome: "none", replaced: [] }
    }
    // The payment may have landed, and been reviewed, before core opened this.
    await fitUnsharedCollections(container, order)
    return replaceLinks(container, orderId, { reason, resend: false })
  })

/**
 * After a claim, exchange or return is cancelled. Core moves the open
 * collection's amount when one is confirmed, but not when it is cancelled.
 */
export async function refreshPaymentLinkAfterCancel(container: MedusaContainer, orderId: string): Promise<RefreshResult> {
  return withOrderLinkLock(container, orderId, async () => {
    const order = await readOrder(container, orderId)
    if (!order || order.status === "canceled" || (await hasSchedule(container, orderId))) {
      return { outcome: "none", replaced: [] }
    }
    await fitUnsharedCollections(container, order, { grow: true })
    return replaceLinks(container, orderId, { reason: "canceled_change", resend: false })
  })
}

/**
 * The link is paid: a Stripe page still open on it must not take the money a
 * second time. PayU cannot be stopped; a second payment there is reported.
 */
async function stopOtherSessions(container: MedusaContainer, c: Collection, paidSessionId?: string) {
  if (c.status !== "completed") return
  for (const s of c.payment_sessions ?? []) {
    if (s.id === paidSessionId || s.status === "authorized" || s.status === "captured") continue
    if ((await stopSession(container, s)) === "paid") await settleOrderSession(container, s.id).catch(() => null)
  }
}

/**
 * Money arrived on an order's link. If that link had been replaced, or asked
 * for less than is owed, keep the payment for what it is, tell staff what is
 * still owed, and put a right link in the buyer's hands.
 */
export async function reviewLatePayment(container: MedusaContainer, paymentId: string): Promise<RefreshResult | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "payment",
    fields: ["id", "amount", "captured_at", "payment_collection_id", "payment_session.id"],
    filters: { id: paymentId },
  })
  const payment = data?.[0]
  if (!payment?.captured_at || !payment.payment_collection_id) return null
  const { data: links } = await query.graph({
    entity: "order_payment_collection",
    fields: ["order_id"],
    filters: { payment_collection_id: payment.payment_collection_id },
  })
  const orderId = links?.[0]?.order_id
  if (!orderId) return null

  return withOrderLinkLock(container, orderId, async () => {
    const order = await readOrder(container, orderId)
    const c = order?.collections.find((x) => x.id === payment.payment_collection_id)
    if (!order || !c || c.metadata?.[PAYMENT_LINK_LATE_KEY]) return null

    const paid = Number(payment.amount)
    const replaced = Boolean(c.metadata?.[PAYMENT_LINK_REPLACED_KEY])
    // Paid at the old amount after an edit moved the collection's.
    const short =
      c.status !== "completed" &&
      (c.payment_sessions ?? []).some((s) => sameMoney(Number(readAmount(s.amount)), paid)) &&
      paid + 0.005 < Number(readAmount(c.amount))
    if (await hasSchedule(container, orderId)) return null
    await stopOtherSessions(container, c, payment.payment_session?.id)
    // The link was open twice, once per payment method, and both were paid.
    const twice = c.payments.filter((p) => p?.captured_at).length > 1 && order.owed < -0.005
    if (!replaced && !short && !twice) {
      await fitUnsharedCollections(container, order)
      return null
    }

    await stamp(
      container,
      c.id,
      { [PAYMENT_LINK_LATE_KEY]: { payment_id: paymentId, amount: paid, at: new Date().toISOString() } },
      short ? { amount: paid, status: "completed", completed_at: new Date() } : {}
    )

    const money = formatMoneyFor(order.currency_code)
    const name = order.display_id ? `#${order.display_id}` : order.id
    const left =
      order.owed > 0.005
        ? `${money(order.owed)} is still owed.`
        : order.owed < -0.005
          ? `That is ${money(-order.owed)} more than the order comes to: it needs a refund.`
          : "Nothing more is owed."
    await tellStaff(
      container,
      twice && !replaced
        ? `Order ${name}: its payment link was paid twice. ${left}`
        : `Order ${name}: ${money(paid)} was paid on an old payment link, after the order changed. ${left}`
    )

    return replaceLinks(container, orderId, { reason: "late_payment", resend: order.owed > 0.005 })
  })
}

async function tellStaff(container: MedusaContainer, description: string) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  logger.error(`[payment-link] ${description}`)
  try {
    const notifications: any = container.resolve(Modules.NOTIFICATION)
    await notifications.createNotifications([
      { to: "", channel: "feed", template: "admin-ui", data: { title: "Paid on an old payment link", description } },
    ])
  } catch (e: any) {
    logger.warn(`[payment-link] admin feed post failed: ${e?.message ?? e}`)
  }
}

export type SettleSessionResult =
  /** `order_id` is null for a buying request deposit (#2984). */
  | { kind: "settled"; order_id: string | null; already: boolean }
  | { kind: "no_order" }
  | { kind: "not_authorized"; error: string }

/**
 * Record a payment made on an ORDER's collection (a payment link), where there
 * is no cart to complete. Also a buying request deposit (#2984). Trusts nobody: authorizing re-asks the provider, so
 * a forged call records nothing. Safe to run twice.
 */
export async function settleOrderSession(container: MedusaContainer, sessionId: string): Promise<SettleSessionResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: sessions } = await query.graph({
    entity: "payment_session",
    fields: ["id", "amount", "payment_collection_id", "payment.id", "payment.captured_at"],
    filters: { id: sessionId },
  })
  const session = sessions?.[0]
  if (!session?.payment_collection_id) return { kind: "no_order" }
  const { data: links } = await query.graph({
    entity: "order_payment_collection",
    fields: ["order_id"],
    filters: { payment_collection_id: session.payment_collection_id },
  })
  const orderId: string | null = links?.[0]?.order_id ?? null
  const deposit = orderId ? null : await depositForCollection(container, session.payment_collection_id)
  if (!orderId && !deposit) return { kind: "no_order" }
  if (session.payment?.captured_at) {
    if (deposit) await confirmEnquiryDeposit(container, deposit.id)
    return { kind: "settled", order_id: orderId, already: true }
  }

  try {
    await processPaymentWorkflow(container).run({
      input: { action: PaymentActions.SUCCESSFUL, data: { session_id: sessionId, amount: session.amount } },
    })
  } catch (e: any) {
    return { kind: "not_authorized", error: e?.message ?? String(e) }
  }
  // Reads our payment rows, so an authorization that was put off opens nothing.
  if (deposit && (await confirmEnquiryDeposit(container, deposit.id)).status === "awaiting_payment") {
    return { kind: "not_authorized", error: "not paid yet" }
  }
  return { kind: "settled", order_id: orderId, already: false }
}
