import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import {
  PAYU_CONFIG_PROVIDER_ID,
  payuContext,
  resolvePartnerPayuCredentials,
  resolveSalesChannelForCollection,
  type ResolvedPayuCredentials,
} from "../../modules/payu-payment/lib/resolve-partner-creds"
import {
  ensureStripeSessionForCollection,
  isCollectionSettled,
  readCollectionForPage,
  resolveCollectionOrderRouting,
} from "./ensure-stripe-session"
import { isDepositProvider } from "../../modules/partner-quote/lib/buying-request"
import { confirmEnquiryDeposit } from "../buying-requests/deposit"
import { depositForCollection } from "../buying-requests/deposit-lookup"
import { isStoreInstance } from "../instance-profile"
import { isPayuProviderId } from "./is-payu-provider"
import { withOrderLinkLock } from "./order-link-record"
import { hasSchedule, settleOrderSession } from "./order-link-refresh"
import { backendOrigin } from "./payment-link-origin"

/**
 * An order's payment link, opened by the buyer: Stripe where the shop has it,
 * PayU where it has that, and what was already paid.
 *
 * PayU goes into the shop's OWN PayU account when it has one, else JYT's.
 *
 * 🔴 A PayU session is never deleted. PayU cannot cancel, so a buyer can still
 * pay one they opened earlier (a UPI app is slow, a second tab), and the
 * session row is the only thing that ties that money to the order. Core's own
 * "create payment session" deletes the others, so PayU sessions are made
 * through the payment module here.
 */

const CLOSED = new Set(["authorized", "captured", "canceled"])
/** Earlier PayU attempts asked about each time: a buyer rarely has more than one open. */
const ATTEMPTS_ASKED = 3

const payuSessions = (collection: any): any[] =>
  ((collection?.payment_sessions ?? []) as any[]).filter((s) => isPayuProviderId(s?.provider_id))

export const payuStartPath = (collectionId: string) => `/stripe/pay/collection/${collectionId}/payu`

type PayuChoice = { providers: string[]; creds: ResolvedPayuCredentials | null }

/** The PayU this order's shop takes, best first. Empty when it takes none. */
async function payuFor(container: MedusaContainer, collection: any, routing: any): Promise<PayuChoice> {
  const none: PayuChoice = { providers: [], creds: null }
  // Deposit orders have their own balance link and schedule.
  const owner = routing.orderId ?? routing.depositId
  if (!owner || String(collection.currency_code).toLowerCase() !== "inr") return none
  if (routing.orderId && (await hasSchedule(container, routing.orderId))) return none
  const enabled = (routing.regionProviderIds as string[]).filter(isPayuProviderId)
  if (!enabled.length) return none

  const payments: any = container.resolve(Modules.PAYMENT)
  const registered = new Set(
    (await payments.listPaymentProviders({ id: enabled, is_enabled: true })).map((p: any) => p.id)
  )
  const channel = await resolveSalesChannelForCollection(container, collection.id)
  const creds = await resolvePartnerPayuCredentials(container, channel)
  const own = PAYU_CONFIG_PROVIDER_ID
  // A dedicated server has no PayU account of its own to fall back on (#343).
  const usable = enabled.filter(
    (id) => registered.has(id) && (id !== own || creds || !isStoreInstance())
  )
  return { providers: usable.sort((a, b) => Number(b === own) - Number(a === own)), creds }
}

/** Whose link this is: an order's, or a buying request deposit's (#2984). */
const ownerOf = (routing: any): string | undefined => routing?.orderId ?? routing?.depositId

/** Ask PayU about the attempts already made on this link and record what was paid. True when something was. */
async function settleEarlierAttempts(container: MedusaContainer, collection: any): Promise<boolean> {
  const open = payuSessions(collection)
    .filter((s) => !CLOSED.has(s.status))
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
    .slice(0, ATTEMPTS_ASKED)
  let paid = false
  for (const s of open) {
    paid = (await settleOrderSession(container, s.id)).kind === "settled" || paid
  }
  return paid
}

export type LinkPage = {
  collection: any | null
  /** The Stripe session to show a card form for, or null. */
  session: any | null
  /** Posting here starts a PayU payment; null when the shop takes no PayU. */
  payu_url: string | null
  settled: boolean
}

/** Everything a payment page needs to show for one link. Never throws on a provider's fault. */
export async function openPaymentLink(container: MedusaContainer, collectionId: string): Promise<LinkPage> {
  const found = await readCollectionForPage(container, collectionId)
  if (!found) return { collection: null, session: null, payu_url: null, settled: false }
  const routing = await resolveCollectionOrderRouting(container, collectionId).catch(() => ({ regionProviderIds: [] as string[] }) as any)

  const open = async (): Promise<LinkPage> => {
    let collection = found
    if (ownerOf(routing) && !isCollectionSettled(collection) && (await settleEarlierAttempts(container, collection))) {
      collection = (await readCollectionForPage(container, collectionId)) ?? collection
    }
    if (isCollectionSettled(collection)) return { collection, session: null, payu_url: null, settled: true }
    if (collection.status === "canceled") return { collection, session: null, payu_url: null, settled: false }

    const payu = await payuFor(container, collection, routing).catch((e: any) => {
      container.resolve(ContainerRegistrationKeys.LOGGER).error(`[pay-collection] PayU not offered on ${collectionId}: ${e?.message ?? e}`)
      return { providers: [] as string[] }
    })
    const stripe = await ensureStripeSessionForCollection(container, collectionId, { optional: payu.providers.length > 0 })
    return {
      collection: stripe.collection ?? collection,
      session: stripe.session,
      payu_url: payu.providers.length ? `${backendOrigin()}${payuStartPath(collectionId)}` : null,
      settled: isCollectionSettled(stripe.collection),
    }
  }
  const owner = ownerOf(routing)
  return owner ? withOrderLinkLock(container, owner, open) : open()
}

export type PayuStart =
  | { kind: "form"; action: string; fields: Record<string, string> }
  /** Paid, replaced, unknown or no PayU: the page says which. */
  | { kind: "page" }
  | { kind: "failed" }

const FORM_FIELDS = ["key", "txnid", "amount", "productinfo", "firstname", "email", "phone", "udf1", "hash"] as const

type Payer = { first_name?: string; phone?: string; email?: string }

async function payerOfOrder(container: MedusaContainer, orderId: string): Promise<Payer> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ["id", "email", "shipping_address.first_name", "shipping_address.phone", "billing_address.first_name", "billing_address.phone"],
    filters: { id: orderId },
  })
  const order = data?.[0]
  return {
    first_name: order?.shipping_address?.first_name || order?.billing_address?.first_name,
    phone: order?.shipping_address?.phone || order?.billing_address?.phone,
    email: order?.email,
  }
}

async function payerOfDeposit(container: MedusaContainer, collectionId: string): Promise<Payer> {
  const enquiry = (await depositForCollection(container, collectionId))?.enquiry
  return {
    first_name: enquiry?.for_customer_name?.split(" ")[0],
    phone: enquiry?.for_customer_phone,
    email: enquiry?.for_customer_email,
  }
}

/** The buyer chose PayU: a new PayU payment for what the link asks today. */
export async function startPayuPayment(container: MedusaContainer, collectionId: string): Promise<PayuStart> {
  const routing = await resolveCollectionOrderRouting(container, collectionId).catch(() => null)
  const owner = ownerOf(routing)
  if (!owner) return { kind: "page" }

  return withOrderLinkLock(container, owner, async () => {
    const collection = await readCollectionForPage(container, collectionId)
    if (!collection || collection.status === "canceled" || isCollectionSettled(collection)) return { kind: "page" }
    // Paid a moment ago and no notice yet: never ask twice.
    if (await settleEarlierAttempts(container, collection)) return { kind: "page" }

    const { providers, creds } = await payuFor(container, collection, routing)
    if (!providers.length) return { kind: "page" }

    const payer = routing?.orderId
      ? await payerOfOrder(container, routing.orderId)
      : await payerOfDeposit(container, collectionId)
    const back = `${backendOrigin()}${payuStartPath(collectionId)}/return`
    const payments: any = container.resolve(Modules.PAYMENT)
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)

    for (const provider_id of providers) {
      try {
        const session = await payments.createPaymentSession(collectionId, {
          provider_id,
          amount: collection.amount,
          currency_code: collection.currency_code,
          // JYT's link reads the way back from here; plain PayU ignores it.
          data: { surl: back, furl: back },
          context: {
            email: payer.email,
            customer: payer,
            ...payuContext(creds),
          },
        })
        const fields: Record<string, string> = { surl: back, furl: back }
        for (const k of FORM_FIELDS) fields[k] = String(session.data?.[k] ?? "")
        return { kind: "form", action: String(session.data.payment_url), fields }
      } catch (e: any) {
        logger.warn(`[pay-collection] ${provider_id} could not start for ${collectionId}: ${e?.message ?? e}`)
      }
    }
    logger.error(`[pay-collection] no PayU payment could be started for ${collectionId}`)
    return { kind: "failed" }
  })
}

/**
 * The buyer is back from PayU. What the browser posts is not believed: PayU is
 * asked about this link's own attempts. The webhook may already have done it.
 */
export async function settleReturnedBuyer(container: MedusaContainer, collectionId: string): Promise<void> {
  const collection = await readCollectionForPage(container, collectionId)
  if (collection && !isCollectionSettled(collection)) await settleEarlierAttempts(container, collection)
}

/**
 * Ask the provider about every open attempt on a deposit, Stripe's too: its
 * webhook may be late when the buyer is already back on the shop.
 */
export async function settleOpenAttempts(container: MedusaContainer, collectionId: string): Promise<void> {
  const collection = await readCollectionForPage(container, collectionId)
  if (!collection) return
  const deposit = await depositForCollection(container, collectionId)
  if (!deposit) return
  if (isCollectionSettled(collection)) {
    // The money is here; only its bookkeeping may have been missed.
    await confirmEnquiryDeposit(container, deposit.id)
    return
  }
  const open = ((collection.payment_sessions ?? []) as any[])
    .filter((s) => isDepositProvider(s?.provider_id) && !CLOSED.has(s.status))
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))
    .slice(0, ATTEMPTS_ASKED)
  for (const s of open) {
    if ((await settleOrderSession(container, s.id)).kind === "settled") return
  }
}
