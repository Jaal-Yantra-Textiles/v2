import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import {
  DEPOSIT_CREDIT_REFERENCE,
  creditProblem,
  depositRefundDays,
  isDepositProvider,
  paymentUnderWay,
  refundDecision,
  refundDueAt,
  unpaidAcceptanceDue,
  type RefundReason,
} from "../../modules/partner-quote/lib/buying-request"
import { clockQuotesOf } from "../../modules/partner-quote/lib/deposit-clock"
import { notifySuppliersOfEnquiry } from "../enquiry-supplier-notice"
import { PAYMENT_SCHEDULE_MODULE } from "../../modules/payment_schedule"
import { getPayuRefunds, partnerPayuCreds, payuRefundOutcome } from "../payments/payu-refund"
import { tellStaffOfRequestAsk } from "../price-asks/buyer"
import { shopName, tellBuyerReceived, tellBuyerRefundRequested, tellBuyerRefunded, tellRequestStaff } from "./notice"

/**
 * The money side of a buying request from a shop (#2984).
 *
 * 🔴 Three rules hold everywhere below:
 *  1. "Paid" is read from our own payment rows (a captured payment by a real
 *     provider, for the full amount), never from what a browser sent.
 *  2. A refund always goes through the payment provider first. A status is
 *     only written after reading the refund back.
 *  3. One lock per deposit, so a webhook sent twice, a decline and the job can
 *     run at the same moment without paying out or crediting twice.
 */

const quotes = (c: MedusaContainer): any => c.resolve(PARTNER_QUOTE_MODULE)
const graph = (c: MedusaContainer): any => c.resolve(ContainerRegistrationKeys.QUERY)
const log = (c: MedusaContainer): any => c.resolve(ContainerRegistrationKeys.LOGGER)

export const withDepositLock = <T>(container: MedusaContainer, depositId: string, run: () => Promise<T>): Promise<T> =>
  (container.resolve(Modules.LOCKING) as any).execute(`enquiry-deposit:${depositId}`, run, { timeout: 60 })

async function readDeposit(container: MedusaContainer, depositId: string): Promise<{ deposit: any; enquiry: any }> {
  const [deposit] = await quotes(container).listPartnerQuoteEnquiryDeposits({ id: depositId }, { take: 1 })
  if (!deposit) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Deposit not found")
  const [enquiry] = await quotes(container).listPartnerQuoteEnquiries(
    { id: deposit.enquiry_id },
    { take: 1, relations: ["suppliers"] }
  )
  return { deposit, enquiry }
}

const update = (container: MedusaContainer, values: Record<string, unknown>) =>
  quotes(container).updatePartnerQuoteEnquiryDeposits(values)

/** Payments that really arrived for this deposit, oldest first. */
async function arrivedPayments(container: MedusaContainer, deposit: any): Promise<any[]> {
  const { data } = await graph(container).graph({
    entity: "payment_collection",
    fields: ["id", "payments.id", "payments.amount", "payments.provider_id", "payments.captured_at"],
    filters: { id: deposit.payment_collection_id },
  })
  return ((data?.[0]?.payments ?? []) as any[])
    .filter((p) => p?.captured_at && isDepositProvider(p.provider_id) && Number(p.amount) + 0.005 >= Number(deposit.amount))
    .sort((a, b) => +new Date(a.captured_at) - +new Date(b.captured_at))
}

/** `error` says why, when it failed. */
type Returned = { state: "done" | "pending" | "failed"; error?: string }

/**
 * Send one payment back in full, or see what became of the last try.
 *
 * 🔴 PayU says yes to a refund it has only queued, and may still fail it days
 * later. So with PayU our own refund row is not the answer: PayU is asked, and
 * until it says the money is back this is `pending`.
 */
async function returnPayment(container: MedusaContainer, paymentId: string): Promise<Returned> {
  const payments: any = container.resolve(Modules.PAYMENT)
  try {
    let payment = await payments.retrievePayment(paymentId, { relations: ["refunds"] })
    const amount = Number(payment.amount)
    const back = (p: any) =>
      ((p.refunds ?? []) as any[])
        .filter((r) => !r.status || r.status === "succeeded")
        .reduce((sum, r) => sum + Number(r.amount), 0)
    // Staff may have refunded it by hand already.
    if (back(payment) + 0.005 < amount) {
      // The fixed key makes a second try the SAME refund, never another one.
      payment = await payments.refundPayment({
        payment_id: paymentId,
        amount,
        idempotency_key: `enquiry-deposit-refund:${paymentId}`,
        note: "Buying request deposit",
      })
    }
    if (back(payment) + 0.005 < amount) return { state: "failed", error: "the provider did not confirm the refund" }
    if (!/^pp_payu/.test(String(payment.provider_id))) return { state: "done" }

    const outcome = await payuSays(container, payment, amount)
    if (outcome !== "failed") return { state: outcome }
    // Our row says it went through and it did not: without this, the next try would find nothing to do.
    const rows = (payment.refunds as any[]).filter((r) => !r.status || r.status === "succeeded").map((r) => r.id)
    await payments.updateRefunds(rows.map((id) => ({ id, status: "failed" })))
    await payments.softDeleteRefunds(rows)
    return { state: "failed", error: "PayU took the refund, but it failed afterwards" }
  } catch (e: any) {
    return { state: "failed", error: String(e?.message ?? e).slice(0, 300) }
  }
}

/** Never throws: when PayU cannot be asked, the refund is not confirmed yet, no more and no less. */
async function payuSays(container: MedusaContainer, payment: any, amount: number): Promise<"done" | "pending" | "failed"> {
  try {
    const env = process.env
    const own = env.PAYU_MERCHANT_KEY && env.PAYU_MERCHANT_SALT
    const creds = partnerPayuCreds(payment.data) ?? (own ? { key: env.PAYU_MERCHANT_KEY!, salt: env.PAYU_MERCHANT_SALT!, mode: env.PAYU_MODE } : null)
    if (!creds || !payment.data?.mihpayid) return "pending"
    return payuRefundOutcome(await getPayuRefunds(creds, String(payment.data.mihpayid)), amount, payment.data.refund_id)
  } catch (e: any) {
    log(container).warn(`[buying-request] payment ${payment.id}: PayU did not say how the refund stands: ${e?.message ?? e}`)
    return "pending"
  }
}

/** PayU usually finishes in a day or two. After this, a person looks. */
const REFUND_WARN_MS = 2 * 24 * 60 * 60 * 1000

/**
 * Call inside the deposit's lock, on a deposit that holds money. False when
 * the refund failed. True does not mean the money is back: the deposit stays
 * `refunding` until that is confirmed, and the hourly job asks again.
 */
async function refundLocked(container: MedusaContainer, deposit: any, enquiry: any, reason: RefundReason, now = new Date()): Promise<boolean> {
  await update(container, { id: deposit.id, status: "refunding", refund_reason: reason })
  // Closed first: nobody should start a quote on money that is going back.
  if (enquiry.status === "open" && reason !== "order_cancelled" && reason !== "not_creditable") {
    await quotes(container).updatePartnerQuoteEnquiries({ id: enquiry.id, status: "closed" })
  }
  const out = await returnPayment(container, deposit.payment_id)
  if (out.state === "done") {
    await update(container, { id: deposit.id, status: "refunded", refunded_at: new Date(), refund_error: null })
    await tellBuyerRefunded(container, deposit, enquiry, reason, deposit.payment_id)
    return true
  }
  if (out.state === "pending") {
    const since = deposit.refund_requested_at ? new Date(deposit.refund_requested_at) : now
    const slow = !deposit.refund_warned_at && now.getTime() - since.getTime() > REFUND_WARN_MS
    await update(container, {
      id: deposit.id,
      refund_error: null,
      refund_requested_at: since,
      ...(slow ? { refund_warned_at: now } : {}),
    })
    await tellBuyerRefundRequested(container, deposit, enquiry, reason, deposit.payment_id)
    if (slow) {
      await tellRequestStaff(
        container,
        "A deposit refund is taking long",
        `${enquiry.title}: PayU took the refund to ${enquiry.for_customer_email} on ${since.toISOString().slice(0, 10)} and has not confirmed it. Check it in the PayU dashboard. We go on asking every hour.`,
        `buying-request-refund-slow:${deposit.id}`
      )
    }
    return true
  }
  const attempts = Number(deposit.refund_attempts ?? 0) + 1
  await update(container, { id: deposit.id, status: "refund_failed", refund_error: out.error, refund_attempts: attempts, refund_requested_at: null, refund_warned_at: null })
  log(container).error(`[buying-request] deposit ${deposit.id}: refund failed (try ${attempts}): ${out.error}`)
  if (attempts === 1 || attempts === MAX_REFUND_TRIES) {
    await tellRequestStaff(
      container,
      "A buying request deposit was not refunded",
      `${enquiry.title}: the refund to ${enquiry.for_customer_email} failed: ${out.error}. ` +
        (attempts < MAX_REFUND_TRIES ? "It is tried again every hour." : "It is no longer tried by itself: open the request and refund it."),
      `buying-request-refund-failed:${deposit.id}:${attempts}`
    )
  }
  return false
}

export const MAX_REFUND_TRIES = 5

/** Partner, buyer and staff hear about a request once it is paid. Safe to repeat. */
async function announce(container: MedusaContainer, deposit: any, enquiry: any) {
  await notifySuppliersOfEnquiry(container, { enquiryId: enquiry.id, supplierPartnerIds: [deposit.partner_id] })
  await tellBuyerReceived(container, deposit, enquiry)
  await tellStaffOfRequestAsk(container, enquiry)
  if (enquiry.wants_jyt_help) {
    await tellRequestStaff(
      container,
      "A buyer asks JYT to step in",
      `${enquiry.for_customer_name ?? "A buyer"} sent ${await shopName(container, deposit.partner_id)} a buying request and wants our help: ${enquiry.title}. Open Buying requests to see it.`,
      `buying-request-help:${enquiry.id}`
    )
  }
}

/**
 * Did the deposit arrive? If so, open the request and give it to the shop's
 * partner. Called by the payment event, PayU's return and webhook, the buyer's
 * status page and the hourly job, in any order and any number of times.
 */
export async function confirmEnquiryDeposit(container: MedusaContainer, depositId: string): Promise<{ status: string }> {
  const done = await withDepositLock(container, depositId, async () => {
    let { deposit, enquiry } = await readDeposit(container, depositId)
    const paid = await arrivedPayments(container, deposit)
    if (!paid.length) return { deposit, enquiry, fresh: false }

    let fresh = false
    if (deposit.status === "awaiting_payment") {
      const first = paid[0]
      const now = new Date()
      const held = {
        payment_id: first.id,
        paid_at: now,
        refund_due_at: refundDueAt(now, depositRefundDays()),
      }
      if (enquiry.status !== "awaiting_deposit" || deposit.refund_reason === "replaced") {
        // Paid on a request the buyer already replaced: it goes straight back.
        await update(container, { id: deposit.id, status: "held", ...held })
        await quotes(container).updatePartnerQuoteEnquiries({ id: enquiry.id, status: "cancelled" })
        await refundLocked(container, { ...deposit, ...held }, { ...enquiry, status: "cancelled" }, "replaced")
      } else {
        // The deposit is marked last: if this stops half way, the next call redoes it.
        if (!(enquiry.suppliers ?? []).some((s: any) => s.supplier_partner_id === deposit.partner_id)) {
          await quotes(container).createPartnerQuoteEnquirySuppliers({
            enquiry_id: enquiry.id,
            supplier_partner_id: deposit.partner_id,
            status: "invited",
          })
        }
        await quotes(container).updatePartnerQuoteEnquiries({ id: enquiry.id, status: "open" })
        await update(container, { id: deposit.id, status: "held", ...held })
        fresh = true
      }
      ;({ deposit, enquiry } = await readDeposit(container, depositId))
    }

    // Paid twice (two tabs, card and PayU): the extra payment goes back.
    for (const extra of paid.filter((p) => p.id !== deposit.payment_id)) {
      const out = await returnPayment(container, extra.id)
      if (out.state === "done") continue
      await tellRequestStaff(
        container,
        "A buying request deposit was paid twice",
        out.state === "failed"
          ? `${enquiry.title}: the second payment ${extra.id} could not be refunded: ${out.error}`
          : `${enquiry.title}: we asked PayU to return the second payment ${extra.id}. Check in the PayU dashboard tomorrow that it went through.`,
        `buying-request-paid-twice:${extra.id}:${out.state}`
      )
    }
    return { deposit, enquiry, fresh }
  })
  if (done.fresh) await announce(container, done.deposit, done.enquiry)
  return { status: done.deposit.status }
}

/**
 * Return a paid deposit when the rules say so: a "no", closed by staff, nobody
 * quoted, the quote ran out, or it was accepted and never paid for.
 *
 * Accepting takes this same lock to put the deposit on the cart, so a quote
 * accepted in its last minute is either credited or refunded, never both.
 */
export async function reviewEnquiryDeposit(container: MedusaContainer, enquiryId: string, now = new Date()): Promise<RefundReason | null> {
  if (!enquiryId) return null
  const [found] = await quotes(container).listPartnerQuoteEnquiryDeposits({ enquiry_id: enquiryId }, { take: 1 })
  if (!found || !["held", "credited"].includes(found.status)) return null
  return withDepositLock(container, found.id, async () => {
    const { deposit, enquiry } = await readDeposit(container, found.id)
    const sent = (await clockQuotesOf(container, [enquiry.id])).get(enquiry.id) ?? []
    if (deposit.status === "credited") {
      const quote = sent.find((q) => q.id === deposit.credited_quote_id)
      // `credited_at` is not kept: an acceptance still running has no
      // `accepted_at`, and `updated_at` then is the moment of the credit.
      if (!quote || unpaidAcceptanceDue({ ...quote, accepted_at: quote.accepted_at ?? deposit.updated_at }) > now) return null
      if (await releaseCredit(container, deposit, now)) return null
      await refundLocked(container, deposit, enquiry, "quote_expired")
      return "quote_expired"
    }
    const reason = refundDecision({ deposit, enquiry, suppliers: enquiry.suppliers ?? [], quotes: sent, now })
    if (reason) await refundLocked(container, deposit, enquiry, reason)
    return reason
  })
}

/** The partner said no. Never fails their answer: the hourly job tries again. */
export async function afterEnquiryDecline(container: MedusaContainer, enquiryId: string) {
  try {
    const reason = await reviewEnquiryDeposit(container, enquiryId)
    if (reason) return
    const [enquiry] = await quotes(container).listPartnerQuoteEnquiries({ id: enquiryId }, { take: 1 })
    if (enquiry?.wants_jyt_help && enquiry.status === "open") {
      await tellRequestStaff(
        container,
        "A shop said no: the buyer wants our help",
        `${enquiry.title}: the shop declined. Invite another maker before the deposit goes back.`,
        `buying-request-declined-help:${enquiryId}`
      )
    }
  } catch (e: any) {
    log(container).error(`[buying-request] decline of ${enquiryId}: deposit not reviewed: ${e?.message ?? e}`)
  }
}

/**
 * Staff return a deposit by hand, whatever the rules say: a buyer who was
 * quoted and did not buy, or a refund that kept failing. A deposit already
 * taken off a PAID order stays with the order: cancel that instead.
 */
export async function refundDepositByStaff(container: MedusaContainer, enquiryId: string): Promise<void> {
  const [found] = await quotes(container).listPartnerQuoteEnquiryDeposits({ enquiry_id: enquiryId }, { take: 1 })
  if (!found) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This request has no deposit")
  await withDepositLock(container, found.id, async () => {
    const { deposit, enquiry } = await readDeposit(container, found.id)
    if (deposit.status === "credited") {
      const kept = await releaseCredit(container, deposit)
      if (kept) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, KEPT[kept])
    } else if (!["held", "refunding", "refund_failed"].includes(deposit.status)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        deposit.status === "refunded" ? "This deposit was already refunded." : "This deposit has not been paid."
      )
    }
    if (!(await refundLocked(container, deposit, enquiry, "staff"))) {
      throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The payment provider did not take the refund. See the request for the reason.")
    }
  })
}

export const orderOfCart = async (container: MedusaContainer, cartId: string): Promise<string | null> => {
  if (!cartId) return null
  const { data } = await graph(container).graph({ entity: "order_cart", fields: ["order_id"], filters: { cart_id: cartId } })
  return data?.[0]?.order_id ?? null
}

async function dropCreditLines(container: MedusaContainer, cartId: string, depositId: string) {
  const carts: any = container.resolve(Modules.CART)
  const lines: any[] = await carts.listCreditLines({ cart_id: cartId, reference: DEPOSIT_CREDIT_REFERENCE, reference_id: depositId })
  if (lines.length) await carts.deleteCreditLines(lines.map((l) => l.id))
}

type Kept = "ordered" | "paying"
const KEPT: Record<Kept, string> = {
  ordered: "This deposit was taken off an order. Cancel that order to return it.",
  paying: "The buyer may be paying for this order right now. Try again tomorrow if no order came of it.",
}

/** Whether a cart was ordered, or paid, or may be being paid right now, and its payment rows. */
export async function paymentStanding(container: MedusaContainer, cartId: string, now: Date) {
  if (await orderOfCart(container, cartId)) return { kept: "ordered" as Kept, collection: null, schedule: null }
  const { data } = await graph(container).graph({
    entity: "cart",
    fields: [
      "id",
      "payment_collection.id",
      "payment_collection.payments.id",
      "payment_collection.payments.canceled_at",
      "payment_collection.payment_sessions.*",
    ],
    filters: { id: cartId },
  })
  const collection = data?.[0]?.payment_collection
  const schedule = await (container.resolve(PAYMENT_SCHEDULE_MODULE) as any).findByCartId(cartId)
  const paying = paymentUnderWay(collection, now) || schedule?.deposit_status === "paid"
  return { kept: paying ? ("paying" as Kept) : null, collection, schedule }
}

/**
 * How much of a quote the buyer already paid with their request: what
 * `creditDepositToCart` takes off when they accept, or took off when they did.
 * Reads only. 0 when nothing comes off.
 */
export async function depositToTakeOff(
  container: MedusaContainer,
  input: {
    quote: { enquiry_id?: string | null; accepted_cart_id?: string | null; currency_code: string }
    total: number | null
  },
  now = new Date()
): Promise<number> {
  const { quote, total } = input
  if (!quote.enquiry_id || total === null) return 0
  const [deposit] = await quotes(container).listPartnerQuoteEnquiryDeposits({ enquiry_id: quote.enquiry_id }, { take: 1 })
  if (!deposit) return 0
  const amount = Number(deposit.amount)
  // Accepted: only what really came off that cart counts.
  if (quote.accepted_cart_id) {
    return deposit.status === "credited" && deposit.credited_cart_id === quote.accepted_cart_id ? amount : 0
  }
  if (deposit.status === "credited") {
    if (!deposit.credited_cart_id || (await paymentStanding(container, deposit.credited_cart_id, now)).kept) return 0
  } else if (deposit.status !== "held") return 0
  return creditProblem({ amount, currency_code: deposit.currency_code }, { total, currency_code: quote.currency_code }) ? 0 : amount
}

/**
 * Take the deposit back off a cart that never became an order. Null when done;
 * otherwise why it stays where it is.
 */
async function releaseCredit(container: MedusaContainer, deposit: any, now = new Date()): Promise<Kept | null> {
  const cartId = deposit.credited_cart_id
  if (!cartId) return "ordered"
  // The checkout holds this same lock, so it cannot finish in between.
  return (container.resolve(Modules.LOCKING) as any).execute(
    cartId,
    async () => {
      const { kept, collection, schedule } = await paymentStanding(container, cartId, now)
      if (kept) return kept

      await dropCreditLines(container, cartId, deposit.id)
      // The cart costs more now. Whoever still pays it must be asked for the
      // new amount, not for one the deposit was already taken off.
      if (schedule) {
        const { data } = await graph(container).graph({ entity: "cart", fields: ["id", "total"], filters: { id: cartId } })
        const schedules: any = container.resolve(PAYMENT_SCHEDULE_MODULE)
        const after = await schedules.retotal(schedule.id, Number(data?.[0]?.total))
        if (collection?.id) {
          const payments: any = container.resolve(Modules.PAYMENT)
          for (const s of collection.payment_sessions ?? []) await payments.deletePaymentSession(s.id).catch(() => {})
          await payments.updatePaymentCollections(collection.id, { amount: Number(after.deposit_amount) })
        }
      }
      return null
    },
    { timeout: 30 }
  )
}

export type CreditResult = { deposit_id: string; credited: boolean; amount: number } | null

/**
 * The buyer accepted a quote for this request: take the deposit off the cart.
 * Null when there is nothing to take off.
 */
export async function creditDepositToCart(
  container: MedusaContainer,
  input: { enquiry_id: string | null | undefined; quote_id: string; cart_id: string }
): Promise<CreditResult> {
  if (!input.enquiry_id) return null
  const [found] = await quotes(container).listPartnerQuoteEnquiryDeposits({ enquiry_id: input.enquiry_id }, { take: 1 })
  if (!found || !["held", "credited"].includes(found.status)) return null
  return withDepositLock(container, found.id, async () => {
    const { deposit, enquiry } = await readDeposit(container, found.id)
    if (deposit.status === "credited") {
      if (deposit.credited_cart_id === input.cart_id) return { deposit_id: deposit.id, credited: true, amount: Number(deposit.amount) }
      // They accepted an earlier quote and did not pay: it moves to this one.
      if (await releaseCredit(container, deposit)) return null
      await update(container, { id: deposit.id, status: "held", credited_cart_id: null, credited_quote_id: null })
    } else if (deposit.status !== "held") return null
    const { data } = await graph(container).graph({
      entity: "cart",
      fields: ["id", "total", "currency_code"],
      filters: { id: input.cart_id },
    })
    const cart = data?.[0]
    const amount = Number(deposit.amount)
    const problem = creditProblem(
      { amount, currency_code: deposit.currency_code },
      { total: Number(cart?.total ?? 0), currency_code: String(cart?.currency_code ?? "") }
    )
    if (problem) {
      log(container).info(`[buying-request] deposit ${deposit.id} not taken off cart ${input.cart_id}: ${problem}; refunding it`)
      await refundLocked(container, deposit, enquiry, "not_creditable")
      return { deposit_id: deposit.id, credited: false, amount: 0 }
    }
    await (container.resolve(Modules.CART) as any).createCreditLines([
      { cart_id: input.cart_id, amount, reference: DEPOSIT_CREDIT_REFERENCE, reference_id: deposit.id },
    ])
    await update(container, {
      id: deposit.id,
      status: "credited",
      credited_cart_id: input.cart_id,
      credited_quote_id: input.quote_id,
    })
    return { deposit_id: deposit.id, credited: true, amount }
  })
}

/** The acceptance failed after the credit: undo it. */
export async function uncreditDeposit(container: MedusaContainer, depositId: string, cartId: string) {
  await withDepositLock(container, depositId, async () => {
    const { deposit } = await readDeposit(container, depositId)
    if (deposit.status !== "credited" || deposit.credited_cart_id !== cartId) return
    await dropCreditLines(container, cartId, depositId)
    await update(container, { id: depositId, status: "held", credited_cart_id: null, credited_quote_id: null })
  })
}

/** The deposit that was taken off this order, or null. */
export async function creditedDepositOfOrder(container: MedusaContainer, orderId: string): Promise<any | null> {
  const service = container.resolve(PARTNER_QUOTE_MODULE, { allowUnregistered: true }) as any
  if (!orderId || !service) return null
  const { data } = await graph(container).graph({ entity: "order_cart", fields: ["cart_id"], filters: { order_id: orderId } })
  const cartId = data?.[0]?.cart_id
  if (!cartId) return null
  const [row] = await service.listPartnerQuoteEnquiryDeposits({ credited_cart_id: cartId, status: "credited" }, { take: 1 })
  return row ?? null
}

/**
 * How much of this order the buyer paid as a deposit beforehand. It lowers
 * `order.total` like a discount, but it is money, so a fee is worked out on
 * the total with it added back.
 */
export async function depositPaidBeforeOrder(container: MedusaContainer, orderId: string): Promise<number> {
  const deposit = await creditedDepositOfOrder(container, orderId)
  return deposit ? Number(deposit.amount) : 0
}

/** The order was cancelled: core returns its payments, this returns the deposit. */
export async function refundDepositOfCancelledOrder(container: MedusaContainer, orderId: string): Promise<boolean> {
  const found = await creditedDepositOfOrder(container, orderId)
  if (!found) return false
  return withDepositLock(container, found.id, async () => {
    const { deposit, enquiry } = await readDeposit(container, found.id)
    if (deposit.status !== "credited") return false
    return refundLocked(container, deposit, enquiry, "order_cancelled")
  })
}

/** All matching deposits, read up front: a refund on the way moves rows between pages. */
async function* allDeposits(container: MedusaContainer, filters: Record<string, unknown>) {
  const page = 500
  const rows: any[] = []
  for (let skip = 0; ; skip += page) {
    const next: any[] = await quotes(container).listPartnerQuoteEnquiryDeposits(filters, {
      select: ["id", "enquiry_id"],
      take: page,
      skip,
      order: { id: "ASC" },
    })
    rows.push(...next)
    if (next.length < page) break
  }
  yield* rows
}

export type DepositSweep = { confirmed: number; refunded: number; retried: number; errors: number }

/** The hourly safety net: money an event missed, requests out of time, refunds that failed. */
export async function sweepEnquiryDeposits(container: MedusaContainer, now = new Date()): Promise<DepositSweep> {
  const out: DepositSweep = { confirmed: 0, refunded: 0, retried: 0, errors: 0 }
  const guard = async (id: string, run: () => Promise<void>) => {
    try {
      await run()
    } catch (e: any) {
      out.errors++
      log(container).error(`[buying-request] deposit ${id}: ${e?.message ?? e}`)
    }
  }
  const list = (filters: Record<string, unknown>) =>
    quotes(container).listPartnerQuoteEnquiryDeposits(filters, { take: 1000, order: { updated_at: "ASC" } }) as Promise<any[]>
  const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000)

  for (const d of await list({ status: "awaiting_payment", created_at: { $gte: daysAgo(7) } })) {
    await guard(d.id, async () => {
      if ((await confirmEnquiryDeposit(container, d.id)).status !== "awaiting_payment") out.confirmed++
    })
  }
  // Told again: every message has a key, so this only sends what was missed.
  for (const d of await list({ status: "held", paid_at: { $gte: daysAgo(1) } })) {
    await guard(d.id, async () => {
      const { deposit, enquiry } = await readDeposit(container, d.id)
      if (deposit.status === "held" && enquiry.status === "open") await announce(container, deposit, enquiry)
    })
  }
  // Every deposit still holding money: when it goes back depends on its
  // quotes, so the answer is worked out per request, not read from a column.
  for await (const d of allDeposits(container, { status: ["held", "credited"] })) {
    await guard(d.id, async () => {
      if (await reviewEnquiryDeposit(container, d.enquiry_id, now)) out.refunded++
    })
  }
  const stuck = [
    // A `refunding` this old belongs to a run that died.
    ...(await list({ status: "refunding", updated_at: { $lte: new Date(now.getTime() - 15 * 60 * 1000) } })),
    ...(await list({ status: "refund_failed", refund_attempts: { $lt: MAX_REFUND_TRIES } })),
  ]
  for (const d of stuck) {
    await guard(d.id, async () => {
      await withDepositLock(container, d.id, async () => {
        const { deposit, enquiry } = await readDeposit(container, d.id)
        if (!["refunding", "refund_failed"].includes(deposit.status)) return
        out.retried++
        await refundLocked(container, deposit, enquiry, (deposit.refund_reason ?? "staff") as RefundReason, now)
      })
    })
  }
  return out
}
