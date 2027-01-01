import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys, PaymentWebhookEvents } from "@medusajs/framework/utils"

import { settlePurchaseBillCardPayment, type StripeAccount } from "../lib/payments/purchase-bill-stripe"

/**
 * Stripe's webhook for a purchase bill paid by card.
 *
 * The card page is made on JYT's own Stripe account, so its events arrive on
 * the account's existing webhook (`/hooks/payment/stripe_stripe` or
 * `…_stripe-au`). Medusa's own handler ignores them (the intent carries no
 * payment session); this one picks out intents that carry a purchase-bill
 * payment id.
 *
 * 🔴 Two checks, both required: the event's signature against that account's
 * webhook secret, then the intent read back from Stripe (`settle…` does that
 * and matches currency, amount and payment id). An unsigned or foreign event
 * records nothing.
 */
const ACCOUNTS: Record<string, { account: StripeAccount; key: string; secret: string }> = {
  stripe_stripe: { account: "main", key: "STRIPE_API_KEY", secret: "STRIPE_WEBHOOK_SECRET" },
  "stripe_stripe-au": { account: "au", key: "STRIPE_AU_KEY", secret: "STRIPE_AU_WEBHOOK_SECRET" },
}

export default async function purchaseBillCardWebhook({ event, container }: SubscriberArgs<any>) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const input = event.data
  const conf = ACCOUNTS[String(input?.provider ?? "")]
  if (!conf) return
  const key = process.env[conf.key]
  const secret = process.env[conf.secret]
  const payload = input?.payload ?? {}
  const raw = payload.rawData?.type === "Buffer" ? Buffer.from(payload.rawData.data) : payload.rawData
  const signature = payload.headers?.["stripe-signature"]
  if (!key || !secret || !raw || !signature) return

  let stripeEvent: any
  try {
    const mod: any = await import("stripe")
    const Stripe = mod.default ?? mod
    stripeEvent = new Stripe(key).webhooks.constructEvent(raw, signature, secret)
  } catch (e: any) {
    // Medusa's own handler reports a bad signature; nothing of ours is recorded.
    return
  }
  if (stripeEvent?.type !== "payment_intent.succeeded") return
  const intent = stripeEvent.data?.object
  if (intent?.metadata?.kind !== "purchase_bill" || !intent?.metadata?.purchase_bill_payment_id || !intent.id) return

  const out = await settlePurchaseBillCardPayment(container, { payment_intent_id: String(intent.id), account: conf.account })
  logger?.info?.(`[purchase-bill-card] webhook ${stripeEvent.id} intent=${intent.id} → ${out.reason} (payment ${out.payment_id ?? "none"})`)
}

export const config: SubscriberConfig = { event: PaymentWebhookEvents.WebhookReceived }
