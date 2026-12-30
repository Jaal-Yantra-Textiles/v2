import type { MedusaContainer } from "@medusajs/framework/types"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import { PARTNER_QUOTE_MODULE } from "../../modules/partner-quote"
import { quoteTotalWithTax } from "../../modules/partner-quote/lib/quote-email"
import { QUOTE_FREIGHT_OPTION_TYPE_CODE } from "../../modules/partner-quote/lib/quote-freight-option"
import { quoteUnusableReason } from "../../modules/partner-quote/lib/token"
import { paymentUnderWay } from "../../modules/partner-quote/lib/buying-request"
import { orderOfCart, paymentStanding } from "../buying-requests/deposit"
import { openSessionState } from "../payments/open-payment-state"
import { stopSession } from "../payments/order-link-refresh"
import { isAcceptingAQuote } from "./quote-only-products"

/**
 * #2608: the cart of an accepted quote.
 *
 * 🔑 Known by the quote's own `accepted_cart_id`. A buyer can write the cart's
 * metadata, so `metadata.quote_id` decides nothing here.
 */
const quotes = (container: MedusaContainer): any => container.resolve(PARTNER_QUOTE_MODULE, { allowUnregistered: true })
const graph = (container: MedusaContainer): any => container.resolve(ContainerRegistrationKeys.QUERY)
const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message)

export const quoteOfCart = async (container: MedusaContainer, cartId: unknown): Promise<any | null> => {
  const service = quotes(container)
  if (!service || typeof cartId !== "string" || !cartId) return null
  return (await service.listPartnerQuotes({ accepted_cart_id: cartId }, { take: 1 }))[0] ?? null
}

/** The pieces and their number were agreed: nothing is added, changed or taken out. */
export const refuseQuoteCartEdit = async (container: MedusaContainer, cartId: unknown) => {
  if (isAcceptingAQuote() || !(await quoteOfCart(container, cartId))) return
  throw refuse("The pieces of this order were agreed in your quote. Reply to us to change them and we will send a new quote.")
}

/** For the one line route whose core workflow has no hook. */
export const refuseQuoteCartEditOnRoute = async (req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
  await refuseQuoteCartEdit(req.scope, req.params.id)
  next()
}

/** Of these delivery options, the ones this cart may use: on a quote's cart only the one it was quoted with. */
export const deliveryForCart = async <T extends { id: string }>(container: MedusaContainer, cartId: unknown, options: T[]): Promise<T[]> => {
  if (!options.length || !(await quoteOfCart(container, cartId))) return options
  const { data } = await graph(container).graph({
    entity: "shipping_option",
    fields: ["id", "type.code"],
    filters: { id: options.map((o) => o.id) },
  })
  // Another quote's option never gets this far: its rule hides it from this cart.
  const quoted = new Set(data.filter((o: any) => o.type?.code === QUOTE_FREIGHT_OPTION_TYPE_CODE).map((o: any) => o.id))
  return options.filter((o) => quoted.has(o.id))
}

export const refuseOtherDelivery = async (container: MedusaContainer, cartId: unknown, options: { id: string }[]) => {
  if ((await deliveryForCart(container, cartId, options)).length === options.length) return
  throw refuse("Delivery was agreed in your quote and cannot be changed here.")
}

/** GET /store/shipping-options: what the shop shows is what the cart accepts. */
export const listOnlyQuotedDelivery = async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
  const cartId = (req.query as any)?.cart_id
  if (!(await quoteOfCart(req.scope, cartId))) return next()
  const send = res.json.bind(res)
  ;(res as any).json = (body: any) => {
    if (!Array.isArray(body?.shipping_options)) return send(body)
    deliveryForCart(req.scope, cartId, body.shipping_options)
      .then((shipping_options) => send({ ...body, shipping_options }))
      .catch(next)
    return res
  }
  next()
}

/**
 * Two quotes for one brief are one order. Once the buyer accepts the newer one,
 * the cart of the older one takes no payment any more.
 *
 * The newer quote's `accepted_cart_id` says so by itself, and it is written
 * before we look whether the older cart is being paid. So a payment either
 * started before and is seen, or finds its cart replaced.
 */
const isReplaced = async (container: MedusaContainer, quote: any): Promise<boolean> => {
  if (!quote?.brief_id) return false
  const newer = await quotes(container).listPartnerQuotes(
    { brief_id: quote.brief_id, id: { $ne: quote.id }, accepted_cart_id: { $ne: null }, created_at: { $gt: quote.created_at } },
    { take: 1, select: ["id"] }
  )
  return newer.length > 0
}

export const isReplacedCart = async (container: MedusaContainer, cartId: unknown): Promise<boolean> =>
  isReplaced(container, await quoteOfCart(container, cartId))

export const refuseReplacedCart = async (container: MedusaContainer, cartId: unknown) => {
  if (await isReplacedCart(container, cartId)) {
    throw refuse("You accepted a newer quote for these pieces, so this order can no longer be paid. Open the newer quote to pay for it.")
  }
}

/**
 * The last check before a cart becomes an order. A replaced cart is refused,
 * unless money may already have been paid on it: then the provider answers, and
 * a payment that arrived becomes an order (staff hear of it) instead of getting lost.
 */
export const refuseUnpaidReplacedCart = async (container: MedusaContainer, cartId: string) => {
  if (!(await isReplacedCart(container, cartId))) return
  const { data } = await graph(container).graph({
    entity: "cart",
    fields: ["id", "payment_collection.payments.id", "payment_collection.payments.provider_id", "payment_collection.payment_sessions.*"],
    filters: { id: cartId },
  })
  const collection = data?.[0]?.payment_collection
  // The cash provider says yes to everything. Only our own server marks a session of it as paid elsewhere.
  const real = (p: any) => p && (!/^pp_system/.test(String(p.provider_id)) || p.data?.external_payment)
  if ([...(collection?.payments ?? []), ...(collection?.payment_sessions ?? [])].some(real)) return
  await refuseReplacedCart(container, cartId)
}

type Busy = "ordered" | "paid" | "typing" | "unsure"

/**
 * Whether an accepted quote's cart was paid, or may be at this moment. A
 * cancelled order does not count.
 *
 * A buyer who opens the checkout and then asks us to change something leaves an
 * open payment behind. So before that stops anybody, its provider is asked: an
 * open payment older than half an hour on which nothing was paid stops nothing.
 */
const busy = async (container: MedusaContainer, cartId: string, now: Date): Promise<{ kept: Busy | null; collection: any }> => {
  const { kept, collection, schedule } = await paymentStanding(container, cartId, now)
  if (kept === "ordered") {
    const { data } = await graph(container).graph({
      entity: "order",
      fields: ["id", "status"],
      filters: { id: await orderOfCart(container, cartId) },
    })
    return { kept: data?.[0]?.status === "canceled" ? null : kept, collection }
  }
  if (!kept) return { kept: null, collection }
  if (schedule?.deposit_status === "paid" || (collection?.payments ?? []).some((p: any) => p && !p.canceled_at)) return { kept: "paid", collection }
  const states = await Promise.all(
    (collection?.payment_sessions ?? [])
      // Each one by the same rule that found the cart busy.
      .filter((s: any) => paymentUnderWay({ payment_sessions: [s] }, now))
      .map((s: any) => openSessionState(container, s, now))
  )
  return { kept: (["paid", "typing", "unsure"] as const).find((k) => states.includes(k)) ?? null, collection }
}

const acceptedOfBrief = async (container: MedusaContainer, briefId: string, not?: string): Promise<any[]> =>
  quotes(container).listPartnerQuotes(
    { brief_id: briefId, accepted_cart_id: { $ne: null }, ...(not ? { id: { $ne: not } } : {}) },
    { take: null }
  )

const TO_STAFF: Record<Busy, string> = {
  ordered: "The buyer already ordered on an earlier quote for this brief. Cancel that order first, or start a new brief.",
  paid: "The buyer paid for the earlier quote of this brief, and its order is on its way. Nothing was sent.",
  typing: "The buyer may be paying for the earlier quote of this brief right now. Try again in 30 minutes.",
  unsure: "The payment provider could not say whether the buyer paid for the earlier quote of this brief. Try again in 30 minutes.",
}
const TO_BUYER: Record<Busy, string> = {
  ordered: "You already ordered on an earlier quote for these pieces. Write to us if you want this one instead.",
  paid: "You already paid on an earlier quote for these pieces. Write to us if you want this one instead.",
  typing: "A payment on your earlier quote for these pieces may be under way. Try again in 30 minutes, or write to us.",
  unsure: "A payment on your earlier quote for these pieces may be under way. Try again in 30 minutes, or write to us.",
}

/** Before a new quote of a brief is sent. */
export const refuseQuoteWhilePaying = async (container: MedusaContainer, briefId: string, now = new Date()) => {
  for (const q of await acceptedOfBrief(container, briefId)) {
    const { kept } = await busy(container, q.accepted_cart_id, now)
    if (kept) throw refuse(TO_STAFF[kept])
  }
}

/**
 * While a new quote is accepted, after it was linked to its cart: refuse when
 * an older cart of the brief is paid or being paid, else end its open payments.
 */
export const closeOlderQuoteCarts = async (container: MedusaContainer, quote: { id: string; brief_id?: string | null }, now = new Date()) => {
  if (!quote.brief_id) return
  for (const old of await acceptedOfBrief(container, quote.brief_id, quote.id)) {
    const cartId = old.accepted_cart_id
    // The checkout holds this lock too, so it cannot finish in between.
    await (container.resolve(Modules.LOCKING) as any).execute(
      cartId,
      async () => {
        const { kept, collection } = await busy(container, cartId, now)
        if (kept) throw refuse(TO_BUYER[kept])
        const payments: any = container.resolve(Modules.PAYMENT)
        for (const s of collection?.payment_sessions ?? []) {
          // PayU and Bitcoin cannot call a payment back. Their session stays, so a late one still finds its cart.
          if (/payu|bitcoin|btcpay/.test(String(s.provider_id))) continue
          // Cancelled first and read back: a card can be charged between our question and now,
          // and a deleted session would leave that money without its cart.
          if (/^pp_stripe/.test(String(s.provider_id)) && (await stopSession(container, s)) !== "stopped") throw refuse(TO_BUYER.typing)
          await payments.deletePaymentSession(s.id).catch(() => {
            throw refuse(TO_BUYER.typing)
          })
        }
      },
      { timeout: 30 }
    )
  }
}

/** The open quotes that end when this draft is sent: every one of this buyer in this shop, and of the same brief. */
export const quotesEndedBy = async (
  container: MedusaContainer,
  draft: { id: string; store_id: string | null; email_sent_to: string | null; brief_id?: string | null }
): Promise<{ id: string; title: string | null; total: number | null; currency_code: string; sent_at: string }[]> => {
  const email = (v: unknown) => String(v ?? "").trim().toLowerCase()
  const open: any[] = await quotes(container).listPartnerQuotes({ store_id: draft.store_id, status: "active" }, { take: null })
  const ended = open.filter(
    (q) =>
      !q.accepted_at &&
      !quoteUnusableReason(q, new Date()) &&
      ((draft.brief_id && q.brief_id === draft.brief_id) || (email(q.email_sent_to) && email(q.email_sent_to) === email(draft.email_sent_to)))
  )
  const briefIds = [...new Set(ended.map((q) => q.brief_id).filter(Boolean))]
  const briefs = briefIds.length ? await quotes(container).listPartnerQuoteBriefs({ id: briefIds }, { take: null }) : []
  return ended.map((q) => ({
    id: q.id,
    title: briefs.find((b: any) => b.id === q.brief_id)?.title ?? null,
    total: quoteTotalWithTax(q) ?? (q.quoted_landed_total == null ? null : Number(q.quoted_landed_total)),
    currency_code: q.currency_code,
    sent_at: new Date(q.created_at).toISOString(),
  }))
}
