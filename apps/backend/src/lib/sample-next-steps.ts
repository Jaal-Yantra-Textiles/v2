import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { resolveFeedbackStoreForOrder } from "../workflows/feedback/lib/resolve-feedback-store"
import { ORDER_DESK_EMAIL } from "./order-approval/order-approval"
import { UPDATES_FROM_EMAIL } from "./email-senders"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "./partner-plan-features"

/**
 * #2732 — a buyer's SAMPLE (swatch set, sample piece) has been delivered:
 * email them how to go into production with us (founder 2026-12-12).
 *
 * A product is a sample when its product type is "Sample" (or "Swatch").
 * The email depends on who the buyer is:
 *   - already a PRODUCER partner: buy this fabric in bulk from your partner
 *     app, then have one of our makers make the garments;
 *   - a partner WITHOUT the producer plan: switch on the producer plan;
 *   - anyone else: register as a producer.
 * Every version also offers the other road: buy the finished pieces through
 * the store, by replying to the email.
 *
 * Once per order (idempotency key). Best-effort: never breaks delivery.
 */

export const SAMPLE_PRODUCT_TYPES = ["sample", "swatch", "samples", "swatches"]

/** PURE — does any line of this order belong to a sample product? */
export function isSampleProductType(value: unknown): boolean {
  return typeof value === "string" && SAMPLE_PRODUCT_TYPES.includes(value.trim().toLowerCase())
}

export type BuyerKind = "producer" | "partner" | "new"

/** PURE — which version of the email. */
export function buyerKind(args: { partner_id: string | null; is_producer: boolean }): BuyerKind {
  if (args.partner_id && args.is_producer) return "producer"
  if (args.partner_id) return "partner"
  return "new"
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!)

export type SampleEmailInput = {
  kind: BuyerKind
  customer_name: string | null
  order_display: string
  samples: string[]
  store_name: string | null
  store_url: string | null
  portal_url: string
  year: number
}

/** PURE — subject and HTML. Exported for unit tests. */
export function composeSampleNextStepsEmail(i: SampleEmailInput): { subject: string; html: string } {
  const hi = i.customer_name ? `Hi ${esc(i.customer_name)},` : "Hello,"
  const what = i.samples.length ? esc(i.samples.join(", ")) : "your sample"
  const store = i.store_name ? esc(i.store_name) : "the store"
  const portal = i.portal_url.replace(/\/$/, "")

  const button = (href: string, label: string) =>
    `<p style="margin:18px 0"><a href="${esc(href)}" style="background:#18181b;color:#fff;text-decoration:none;padding:11px 20px;border-radius:8px;font-size:14px;display:inline-block">${label}</a></p>`

  const steps =
    i.kind === "producer"
      ? `<p style="font-size:14px;line-height:1.6;color:#3f3f46">You are set up as a producer with us, so you can go straight to production:</p>` +
        `<ol style="font-size:14px;line-height:1.7;color:#3f3f46;padding-left:20px"><li>Buy this fabric in the quantity you need from your partner app. We check it before the weaver is paid.</li><li>Send the work to one of our makers to make your garments. You get one estimate, and we check their work too.</li></ol>` +
        button(`${portal}/orders/purchases/create`, "Buy this fabric in bulk")
      : i.kind === "partner"
        ? `<p style="font-size:14px;line-height:1.6;color:#3f3f46">You already have a partner account. Switch on the <strong>producer plan</strong> to go into production with us:</p>` +
          `<ol style="font-size:14px;line-height:1.7;color:#3f3f46;padding-left:20px"><li>Buy this fabric in the quantity you need through our partner platform. We check it before the weaver is paid.</li><li>Have one of our makers make your garments. One estimate, and we check their work too.</li></ol>` +
          button(`${portal}/settings/plan`, "Switch on the producer plan")
        : `<p style="font-size:14px;line-height:1.6;color:#3f3f46">Want to make garments from it? Register as a <strong>producer</strong> with Jaal Yantra Textiles:</p>` +
          `<ol style="font-size:14px;line-height:1.7;color:#3f3f46;padding-left:20px"><li>Buy this fabric in the quantity you need through our partner platform. We check it before the weaver is paid.</li><li>Have one of our makers make your garments. One estimate, and we check their work too.</li></ol>` +
          button(`${portal}/register`, "Register as a producer")

  const finished =
    `<div style="background:#f4f4f5;padding:14px 16px;border-radius:10px;margin:18px 0">` +
    `<strong style="font-size:14px">Rather buy the finished pieces?</strong>` +
    `<p style="font-size:13px;line-height:1.6;color:#3f3f46;margin:6px 0 0">Reply to this email with what you would like, how many and by when, and we will make them for you through ${store}.</p>` +
    `</div>`

  const html =
    `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#18181b">` +
    `<h1 style="font-size:18px;margin:0 0 12px">${hi} your sample has arrived</h1>` +
    `<p style="font-size:14px;line-height:1.6;color:#3f3f46">We hope you like ${what} from order <strong>${esc(i.order_display)}</strong>.</p>` +
    steps +
    finished +
    (i.store_url ? `<p style="font-size:13px;color:#3f3f46">Browse more at <a href="${esc(i.store_url)}" style="color:#18181b">${store}</a>.</p>` : "") +
    `<p style="font-size:12px;color:#a1a1aa;margin-top:24px">Jaal Yantra Textiles · ${i.year}</p></div>`

  return { subject: `Your sample has arrived: ready to produce? (${i.order_display})`, html }
}

const partnerPortal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")

/**
 * delivery.created → if the order has a sample line, email the buyer the next
 * steps. Returns what happened, for logs and tests.
 */
export async function sendSampleNextSteps(
  container: any,
  input: { fulfillment_id: string; no_notification?: boolean }
): Promise<{ sent: boolean; reason?: string; kind?: BuyerKind; order_id?: string }> {
  if (input.no_notification) return { sent: false, reason: "no_notification" }
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: fdata } = await query.graph({
    entity: "fulfillment",
    fields: ["id", "order.id"],
    filters: { id: input.fulfillment_id },
  })
  const orderId: string | undefined = fdata?.[0]?.order?.id
  if (!orderId) return { sent: false, reason: "no order for this fulfillment" }

  const { data: odata } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "email",
      "metadata",
      "sales_channel_id",
      "shipping_address.first_name",
      "items.product_id",
      "items.product_title",
      "items.product_type",
    ],
    filters: { id: orderId },
  })
  const order = odata?.[0]
  if (!order?.email) return { sent: false, reason: "no buyer email", order_id: orderId }
  if (order.metadata?.no_notification) return { sent: false, reason: "no_notification", order_id: orderId }

  // The type now, from the product (an order placed before the product was
  // typed "Sample" still counts), or as snapshotted on the line.
  const items: any[] = order.items || []
  const productIds = Array.from(new Set(items.map((i) => i.product_id).filter(Boolean)))
  const typeByProduct = new Map<string, string | null>()
  if (productIds.length) {
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "type.value"],
      filters: { id: productIds },
    })
    for (const p of products || []) typeByProduct.set(p.id, p.type?.value ?? null)
  }
  const sampleLines = items.filter(
    (i) => isSampleProductType(typeByProduct.get(i.product_id)) || isSampleProductType(i.product_type)
  )
  if (!sampleLines.length) return { sent: false, reason: "no sample in this order", order_id: orderId }

  // Is the buyer one of our partners, and a producer?
  let partnerId: string | null = null
  try {
    const { data: admins } = await query.graph({
      entity: "partner_admin",
      fields: ["id", "partner.id"],
      filters: { email: String(order.email).trim().toLowerCase() },
    })
    partnerId = admins?.find((a: any) => a?.partner?.id)?.partner?.id ?? null
  } catch {
    partnerId = null
  }
  const isProducer = partnerId
    ? await partnerHasPlanFeature(container, partnerId, PLAN_FEATURE_PRODUCER).catch(() => false)
    : false
  const kind = buyerKind({ partner_id: partnerId, is_producer: isProducer })

  const store = await resolveFeedbackStoreForOrder(container, {
    orderId,
    salesChannelId: order.sales_channel_id ?? null,
  }).catch(() => null)

  const { subject, html } = composeSampleNextStepsEmail({
    kind,
    customer_name: order.shipping_address?.first_name ?? null,
    order_display: order.display_id ? `#${order.display_id}` : orderId,
    samples: Array.from(new Set(sampleLines.map((l) => l.product_title).filter(Boolean))),
    store_name: store?.store_name ?? null,
    store_url: store?.origin ?? null,
    portal_url: partnerPortal(),
    year: new Date().getFullYear(),
  })

  await container.resolve(Modules.NOTIFICATION).createNotifications({
    to: order.email,
    channel: "email",
    template: "sample-next-steps",
    idempotency_key: `sample-next-steps:${orderId}`,
    resource_type: "order",
    resource_id: orderId,
    data: {
      _template_subject: subject,
      _template_html_content: html,
      _template_from: UPDATES_FROM_EMAIL,
      // Replies ("make them for me") reach our order desk.
      _template_reply_to: process.env.ADMIN_NOTIFY_EMAIL || ORDER_DESK_EMAIL,
      _template_processed: true,
      buyer_kind: kind,
    },
  } as any)
  return { sent: true, kind, order_id: orderId }
}
