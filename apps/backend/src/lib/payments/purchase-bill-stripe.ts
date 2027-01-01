import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { nextBillStatus, nextBillStep } from "../../modules/inventory_orders/lib/purchase-bill"
import { balanceHeldForQualityCheck } from "../../modules/inventory_orders/lib/purchase-bill-job"
import { startBillJobs } from "../../workflows/design-inquiries/start-estimate-job"
import { fetchExchangeRateQuote, type ExchangeRateQuote } from "../fx/exchange-rate"
import { cancelOpenBillPayment, cancelPendingBillPayment } from "./cancel-open-bill-payment"
import { deactivatePayuLink } from "./payu-link-admin"
import { activatePaidBillMaterials, alertAdmin, liveBillFor, sendBillOrdersToSuppliers } from "./purchase-bill-payu"

/**
 * A partner outside India pays a rupee purchase bill by card (founder,
 * 2027-01-01: "convert to their currency").
 *
 * - The bill stays in rupees. The card is charged in the partner's store
 *   currency on one of JYT's OWN Stripe accounts (AUD on the Australian
 *   account, every other currency on the main one).
 * - The rate is the ECB reference rate already used in this repo
 *   (`lib/fx/exchange-rate.ts`), with NO margin added. No rate, no charge:
 *   there is no fallback rate.
 * - The quote is FROZEN on the payment row when the card page is made
 *   (currency, amount, rate, its date, its source) and is void after
 *   `QUOTE_MINUTES`; the Stripe page expires at the same moment.
 * - 🔴 Money counts only after Stripe's signed webhook, and only when the
 *   intent read back from Stripe is succeeded, in exactly that currency, for
 *   exactly that amount, and carries this payment's id. Nothing the buyer's
 *   browser sends is ever read.
 * - Once counted, the bill is settled for the full rupee figure of the step.
 *   Any difference between the quote and what Stripe pays out is JYT's.
 */

/** How long a card quote (and its Stripe page) lives. Stripe's own minimum for a page is 30 minutes. */
export const QUOTE_MINUTES = 30

export const CARD_WORDS = {
  unavailable: "Card payment cannot be opened just now. Nothing was charged.",
  no_rate: "We could not get today's exchange rate, so card payment cannot be opened just now. Nothing was charged.",
  rupee_store: "Card payment in your own currency is for stores outside India. Pay this bill with the rupee link.",
  too_small: "This amount is too small to charge to a card.",
} as const

/** Currencies Stripe counts in whole units. Everything else here has two decimals. */
const ZERO_DECIMAL = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf"])
/** Three-decimal currencies are not offered: Stripe wants them rounded in a way we have not tested. */
const THREE_DECIMAL = new Set(["bhd", "jod", "kwd", "omr", "tnd"])

export const minorUnitsPerUnit = (currency: string) => (ZERO_DECIMAL.has(currency.toLowerCase()) ? 1 : 100)

export type CardQuote = {
  /** The rupees this payment settles on the bill. */
  amount_inr: number
  charge_currency: string
  /** What the card is charged, in units of `charge_currency` (12.34). */
  charged_amount: number
  /** The same, as Stripe takes it (1234). */
  charged_minor: number
  /** Units of `charge_currency` for one rupee. */
  fx_rate: number
  fx_rate_date: string
  fx_source: string
}

/**
 * PURE: the quote for a rupee amount.
 *
 * Rounding rule: rupees × rate, rounded HALF UP to the currency's smallest
 * unit (cents; whole units for zero-decimal currencies), once, on the total
 * of the payment. Never per line. Refuses an amount under Stripe's floor of
 * 0.50 units (50 for a zero-decimal currency).
 */
export function cardQuote(amountInr: number, currency: string, rate: ExchangeRateQuote): CardQuote {
  const code = String(currency || "").toLowerCase()
  if (!/^[a-z]{3}$/.test(code) || code === "inr" || THREE_DECIMAL.has(code)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CARD_WORDS.rupee_store)
  }
  if (!(amountInr > 0) || !(rate?.rate > 0) || !rate.date) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CARD_WORDS.no_rate)
  }
  const per = minorUnitsPerUnit(code)
  // The epsilon keeps a float like 1.005 * 100 = 100.49999 from rounding down.
  const minor = Math.round(amountInr * rate.rate * per + 1e-7)
  if (minor < (per === 1 ? 50 : 50)) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CARD_WORDS.too_small)
  }
  return {
    amount_inr: amountInr,
    charge_currency: code,
    charged_amount: minor / per,
    charged_minor: minor,
    fx_rate: rate.rate,
    fx_rate_date: rate.date,
    fx_source: rate.source,
  }
}

export type StripeAccount = "main" | "au"

/** PURE: AUD goes through JYT's Australian account when it is configured; everything else through the main one. */
export function stripeAccountFor(
  currency: string,
  env: Record<string, string | undefined> = process.env
): { account: StripeAccount; key: string } | null {
  if (String(currency).toLowerCase() === "aud" && env.STRIPE_AU_KEY) return { account: "au", key: env.STRIPE_AU_KEY }
  return env.STRIPE_API_KEY ? { account: "main", key: env.STRIPE_API_KEY } : null
}

const keyOf = (account: string | null | undefined, env: Record<string, string | undefined> = process.env) =>
  account === "au" ? env.STRIPE_AU_KEY : env.STRIPE_API_KEY

async function stripeClient(key: string): Promise<any> {
  const mod: any = await import("stripe")
  const Stripe = mod.default ?? mod
  return new Stripe(key)
}

/**
 * The currency a partner's OWN store sells in, or null when they have no
 * store. (Not `resolveStoreCurrency`: that falls back to JYT's store, and
 * JYT's rupees must never decide what a partner is charged in.)
 */
export async function partnerCardCurrency(container: any, partnerId: string): Promise<string | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "stores.supported_currencies.*"],
    filters: { id: partnerId },
  })
  const code = (data?.[0]?.stores ?? [])
    .flatMap((s: any) => s?.supported_currencies ?? [])
    .find((c: any) => c?.is_default)?.currency_code
  return code ? String(code).toLowerCase() : null
}

/** May this partner pay by card in their own currency, and in which? Only stores that do not sell in rupees. */
export async function cardPaymentFor(container: any, partnerId: string): Promise<{ currency: string } | null> {
  const currency = await partnerCardCurrency(container, partnerId)
  if (!currency || currency === "inr" || THREE_DECIMAL.has(currency)) return null
  return stripeAccountFor(currency) ? { currency } : null
}

export type OpenCardPayment = {
  payment_id: string
  url: string
  expires_at: string
  quote: CardQuote
  reused: boolean
}

const portal = () => (process.env.PARTNER_UI_URL || process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/+$/, "")

const quoteOf = (p: any): CardQuote => ({
  amount_inr: Number(p.amount),
  charge_currency: String(p.charge_currency),
  charged_amount: Number(p.charged_amount),
  charged_minor: Math.round(Number(p.charged_amount) * minorUnitsPerUnit(String(p.charge_currency))),
  fx_rate: Number(p.fx_rate),
  fx_rate_date: String(p.fx_rate_date),
  fx_source: String(p.fx_source),
})

/**
 * Open (or hand back) the card page for what is due on the bill now. The
 * caller holds the bill's lock. Throws in plain words; when it throws, nothing
 * was charged and no card page is left open.
 */
export async function openPurchaseBillCardPayment(
  container: any,
  input: { bill_id: string; buyer_partner_id: string; now?: Date }
): Promise<OpenCardPayment> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const now = input.now ?? new Date()
  const bill = await svc.retrievePurchaseBill(input.bill_id, { relations: ["payments", "adjustments", "jobs", "orders"] }).catch(() => null)
  if (!bill || bill.buyer_partner_id !== input.buyer_partner_id) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Bill not found.")
  }
  if (String(bill.currency_code ?? "inr").toLowerCase() !== "inr") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CARD_WORDS.unavailable)
  }
  const card = await cardPaymentFor(container, input.buyer_partner_id)
  if (!card) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CARD_WORDS.rupee_store)
  const account = stripeAccountFor(card.currency)!

  const payments = (bill.payments ?? []).filter((p: any) => !p.deleted_at)
  const step = nextBillStep(bill, payments, bill.adjustments ?? [])
  if (!step) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "This bill is already paid.")
  if (step.kind === "balance" && balanceHeldForQualityCheck(bill.jobs ?? [], bill)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "The balance is due once you have checked the maker's work. Finish your 'Maker job quality check' task first."
    )
  }

  const open = payments.find((p: any) => p.status === "pending")
  if (
    open &&
    open.provider === "stripe" &&
    open.kind === step.kind &&
    Number(open.amount) === step.amount &&
    open.stripe_url &&
    open.charge_currency === card.currency &&
    open.quote_expires_at &&
    new Date(open.quote_expires_at).getTime() - now.getTime() > 60 * 1000
  ) {
    return { payment_id: open.id, url: open.stripe_url, expires_at: new Date(open.quote_expires_at).toISOString(), quote: quoteOf(open), reused: true }
  }

  // The rate first: with no rate nothing is touched, and the rupee link (if any) stays good.
  let rate: ExchangeRateQuote
  try {
    rate = await fetchExchangeRateQuote("inr", card.currency)
  } catch (e: any) {
    logger?.warn?.(`[purchase-bill-card] bill=${bill.id}: no INR→${card.currency} rate: ${e?.message ?? e}`)
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CARD_WORDS.no_rate)
  }
  const quote = cardQuote(step.amount, card.currency, rate)

  if (open) {
    // Paid between the read and now: never cancelled under the money.
    if (!(await cancelPendingBillPayment(container, open.id, { cancelled_reason: "replaced by a card page" }))) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A payment on this bill just went through. Reload the bill to see what is still due.")
    }
    if (open.payu_invoice) await deactivatePayuLink(String(open.payu_invoice)).catch(() => null)
    if (open.provider === "stripe" && open.stripe_session_id) {
      await expireSession(open.stripe_account, open.stripe_session_id, logger)
    }
  }

  const expires = new Date(now.getTime() + QUOTE_MINUTES * 60 * 1000)
  const payment = await svc.createPurchaseBillPayments({
    bill_id: bill.id,
    kind: step.kind,
    amount: step.amount,
    provider: "stripe",
    stripe_account: account.account,
    charge_currency: quote.charge_currency,
    charged_amount: quote.charged_amount,
    fx_rate: quote.fx_rate,
    fx_rate_date: quote.fx_rate_date,
    fx_source: quote.fx_source,
    quote_expires_at: expires,
  })

  const firstOrder = ((bill.orders ?? []) as any[])[0]?.id
  const back = firstOrder ? `${portal()}/orders/purchases/${firstOrder}` : `${portal()}/orders/purchases`
  const meta = { kind: "purchase_bill", purchase_bill_payment_id: String(payment.id), purchase_bill_id: String(bill.id) }
  try {
    const stripe = await stripeClient(account.key)
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: quote.charge_currency,
            unit_amount: quote.charged_minor,
            product_data: { name: `Purchase bill ${String(bill.id).slice(-6).toUpperCase()}` },
          },
        },
      ],
      metadata: meta,
      // What the webhook reads: the intent of this page carries our payment id.
      payment_intent_data: { metadata: meta },
      expires_at: Math.floor(expires.getTime() / 1000),
      success_url: `${back}?card=paid`,
      cancel_url: `${back}?card=cancelled`,
    })
    if (!session?.id || !session?.url) throw new Error("Stripe returned no card page")
    await svc.updatePurchaseBillPayments({ id: payment.id, stripe_session_id: session.id, stripe_url: session.url })
    return { payment_id: payment.id, url: session.url, expires_at: expires.toISOString(), quote, reused: false }
  } catch (e: any) {
    logger?.warn?.(`[purchase-bill-card] bill=${bill.id} payment=${payment.id}: card page not created: ${e?.message ?? e}`)
    await cancelPendingBillPayment(container, payment.id, { cancelled_reason: "card page could not be created" })
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, CARD_WORDS.unavailable)
  }
}

/** Close a card page that is no longer wanted. Never throws. */
export async function expireSession(account: string | null, sessionId: string, logger?: any) {
  try {
    const key = keyOf(account)
    if (!key) return
    await (await stripeClient(key)).checkout.sessions.expire(sessionId)
  } catch (e: any) {
    // Already paid or already expired: a payment on it still reaches the webhook.
    logger?.info?.(`[purchase-bill-card] session ${sessionId} not expired: ${e?.message ?? e}`)
  }
}

export type CardSettleResult = { settled: boolean; reason: string; payment_id: string | null; bill_id: string | null }

/**
 * PURE: does this intent, as Stripe itself reports it, pay this payment row?
 * Returns the reason it does not, or null when it does.
 */
export function intentMismatch(
  payment: { id: string; provider?: string | null; charge_currency?: string | null; charged_amount?: any },
  intent: { status?: string; currency?: string; amount_received?: number; metadata?: Record<string, any> | null }
): string | null {
  if (payment.provider !== "stripe" || !payment.charge_currency || payment.charged_amount == null) return "not_a_card_payment"
  if (intent?.metadata?.purchase_bill_payment_id !== payment.id) return "intent_for_something_else"
  if (intent.status !== "succeeded") return "not_succeeded"
  if (String(intent.currency ?? "").toLowerCase() !== String(payment.charge_currency).toLowerCase()) return "wrong_currency"
  const expected = Math.round(Number(payment.charged_amount) * minorUnitsPerUnit(String(payment.charge_currency)))
  if (Number(intent.amount_received) !== expected) return "wrong_amount"
  return null
}

/**
 * Stripe's signed webhook said an intent succeeded. Read the intent back
 * from Stripe with the account's own key and count it only if it is exactly
 * the frozen quote. Safe to repeat: the row is claimed with one UPDATE.
 */
export async function settlePurchaseBillCardPayment(
  container: any,
  input: { payment_intent_id: string; account: StripeAccount }
): Promise<CardSettleResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const svc: any = container.resolve(ORDER_INVENTORY_MODULE)
  const none = (reason: string, payment_id: string | null = null, bill_id: string | null = null) => ({ settled: false, reason, payment_id, bill_id })

  const key = keyOf(input.account)
  if (!key) return none("account_not_configured")
  let intent: any
  try {
    intent = await (await stripeClient(key)).paymentIntents.retrieve(input.payment_intent_id)
  } catch (e: any) {
    logger?.warn?.(`[purchase-bill-card] intent ${input.payment_intent_id} could not be read back: ${e?.message ?? e}`)
    return none("intent_not_found")
  }
  const paymentId = intent?.metadata?.purchase_bill_payment_id ? String(intent.metadata.purchase_bill_payment_id) : null
  if (!paymentId) return none("not_a_purchase_bill_intent")
  const payment = await svc.retrievePurchaseBillPayment(paymentId).catch(() => null)
  if (!payment) return none("payment_not_found", paymentId)
  let billId: string = payment.bill_id

  // The account that made the page is the only one whose intent counts.
  if (payment.stripe_account !== input.account) return none("wrong_account", paymentId, billId)
  const why = intentMismatch(payment, intent)
  if (why) {
    if (why === "wrong_amount" || why === "wrong_currency") {
      await alertAdmin(
        container,
        "Card payment does not match its quote",
        `Stripe intent ${intent.id} for payment ${paymentId} (bill ${billId}) took ${intent.amount_received} ${intent.currency}, but the quote was ${payment.charged_amount} ${payment.charge_currency}. Nothing was recorded. Check it in Stripe and refund or record it by hand.`
      )
    }
    return none(why, paymentId, billId)
  }

  const heal = async (reason: string) => {
    const sent = await sendBillOrdersToSuppliers(container, billId)
    await activatePaidBillMaterials(container, billId)
    await startBillJobs(container, billId)
    logger?.info?.(`[purchase-bill-card] payment=${paymentId} ${reason}; sent ${sent.length} order(s)`)
    return { settled: true, reason, payment_id: paymentId, bill_id: billId }
  }
  if (payment.status === "paid") return heal("already_paid")

  const late = payment.status === "cancelled"
  let movedFrom: string | null = null
  if (late) {
    // The page was replaced, but the card was charged before Stripe closed it. The money is real.
    const owner = await liveBillFor(container, billId)
    if (!owner) {
      await alertAdmin(
        container,
        "Card payment on a cancelled bill",
        `Stripe intent ${intent.id} paid ${payment.charged_amount} ${payment.charge_currency} for payment ${paymentId} on cancelled bill ${billId}. Refund it in Stripe and record the refund.`
      )
      return none("payment_cancelled", paymentId, billId)
    }
    if (owner.id !== billId) {
      movedFrom = billId
      billId = owner.id
    }
  }

  const pg: any = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  let won: any
  try {
    won = await pg.raw(
      `update inventory_purchase_bill_payment
          set status = 'paid', bill_id = ?, stripe_payment_intent_id = ?, paid_at = now(), updated_at = now()
        where id = ? and deleted_at is null and provider = 'stripe'
          and status ${late ? "= 'cancelled'" : "not in ('paid', 'cancelled')"}
        returning id`,
      [billId, intent.id, paymentId]
    )
  } catch (e: any) {
    if (String(e?.code) === "23505") return none("intent_already_used", paymentId, billId)
    throw e
  }
  if (!(won?.rows ?? []).length) {
    const nowRow = await svc.retrievePurchaseBillPayment(paymentId).catch(() => null)
    if (!late && nowRow?.status === "cancelled") return settlePurchaseBillCardPayment(container, input)
    return { settled: true, reason: "already_paid", payment_id: paymentId, bill_id: billId }
  }
  if (late) {
    await alertAdmin(
      container,
      "Card payment on a replaced page: recorded",
      `Payment ${paymentId} (Stripe ${intent.id}, ${payment.charged_amount} ${payment.charge_currency} for ₹${Number(payment.amount)}) on bill ${billId} arrived on a card page that had been replaced. Stripe confirmed it, so it is recorded${movedFrom ? ` (its fabric had moved there from bill ${movedFrom})` : ""}. Check the bill: anything paid beyond what is owed shows as refund due.`
    )
    await cancelOpenBillPayment(container, billId, "money arrived on an earlier card page").catch(() => null)
  }

  const bill = await svc.retrievePurchaseBill(billId, { relations: ["payments", "adjustments"] })
  await svc.updatePurchaseBills({ id: billId, status: nextBillStatus(bill, bill.payments ?? [], bill.adjustments ?? []) })
  return heal("paid")
}
