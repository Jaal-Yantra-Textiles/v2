/**
 * Telling the MAKER about drop-ship orders (gap 2 of #2732).
 *
 * Until now a maker only learned of a new drop-ship order by opening "Ship for
 * sellers". Now (founder 2026-12-07, push + WhatsApp):
 *   - the moment a buyer's order is placed: a bell entry and a push in the
 *     partner app, plus a WhatsApp to the maker's connected number;
 *   - if they still haven't accepted it 24 hours later: one reminder, the same
 *     way. Never more than one.
 *
 * The maker sees what to pack, for which seller, and the destination town —
 * never the price, the buyer's name or the street (the portal shows the full
 * address once they open it).
 *
 * Both sends are idempotent per (order, maker) and best-effort: an order is
 * never held up because a message could not go.
 */
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { createPartnerNotification } from "./notifications/create-partner-notification"
import { DROPSHIP_POINT_KEY, readDropshipState } from "./dropship"
import { loadSupplierShipments, type SupplierShipment } from "./dropship-supplier"
import { sendPartnerText } from "../workflows/whatsapp/send-partner-text"

/** Hours after the order before the one reminder goes. */
export const DROPSHIP_REMINDER_AFTER_HOURS = 24
/** Orders older than this are not reminded about at all (stale, or handled offline). */
const REMINDER_MAX_AGE_DAYS = 7

export const DROPSHIP_CONTEXT_TYPE = "dropship_order"

export type DropshipAlertFacts = {
  greet_name: string
  language: string
  seller_name: string | null
  display_id: number | null
  items: Array<{ title: string; variant_title?: string | null; quantity: number }>
  ship_to: { city?: string | null; postal_code?: string | null }
  link: string
}

const portal = () => (process.env.PARTNER_PORTAL_URL || "https://partner.jaalyantra.com").replace(/\/$/, "")
export const dropshipOrderLink = (orderId: string) => `${portal()}/orders/ship-for-sellers/${orderId}`

const itemLine = (i: DropshipAlertFacts["items"][number]) =>
  `${i.quantity} × ${i.title}${i.variant_title ? ` (${i.variant_title})` : ""}`
const ref = (f: Pick<DropshipAlertFacts, "display_id">) => (f.display_id != null ? `#${f.display_id}` : "")
const place = (f: Pick<DropshipAlertFacts, "ship_to">) =>
  [f.ship_to.city, f.ship_to.postal_code].filter(Boolean).join(" ")
const seller = (f: Pick<DropshipAlertFacts, "seller_name">) => f.seller_name || "a seller on JYT"

/** PURE — the WhatsApp for a new drop-ship order. English, else Hinglish. */
export function composeDropshipOrderMessage(f: DropshipAlertFacts): string {
  const items = f.items.map(itemLine)
  const to = place(f)
  if (f.language === "english") {
    return [
      `Hello ${f.greet_name}, you have a new order to ship for ${seller(f)} (order ${ref(f)}).`,
      "",
      ...items,
      to ? `Ships to: ${to}` : null,
      "",
      `Please accept it and book the courier pickup: ${f.link}`,
    ]
      .filter((l) => l !== null)
      .join("\n")
  }
  return [
    `Namaste ${f.greet_name} ji, ${seller(f)} ke liye aapko ek naya order ship karna hai (order ${ref(f)}).`,
    "",
    ...items,
    to ? `Bhejna hai: ${to}` : null,
    "",
    `Kripya order accept karke courier pickup book kar dijiye: ${f.link}`,
  ]
    .filter((l) => l !== null)
    .join("\n")
}

/** PURE — the one reminder, 24 hours on. */
export function composeDropshipReminder(f: DropshipAlertFacts): string {
  const items = f.items.map(itemLine).join(", ")
  if (f.language === "english") {
    return [
      `Hello ${f.greet_name}, order ${ref(f)} for ${seller(f)} is still waiting for you: ${items}.`,
      "",
      `The buyer has paid. Please accept it and book the courier pickup today: ${f.link}`,
    ].join("\n")
  }
  return [
    `Namaste ${f.greet_name} ji, ${seller(f)} ka order ${ref(f)} abhi bhi aapka intezaar kar raha hai: ${items}.`,
    "",
    `Buyer payment kar chuka hai. Kripya aaj hi accept karke courier pickup book kar dijiye: ${f.link}`,
  ].join("\n")
}

/** PURE — the bell/push title and body. */
export function dropshipBellText(s: Pick<SupplierShipment, "seller_name" | "display_id" | "items" | "ship_to">, reminder = false) {
  const items = s.items.map(itemLine).join(", ")
  const to = [s.ship_to?.city, s.ship_to?.postal_code].filter(Boolean).join(" ")
  return {
    title: reminder
      ? `Still waiting: order ${ref(s)} for ${seller(s)}`
      : `New order to ship for ${seller(s)}`,
    description: [`Order ${ref(s)}`, items, to ? `to ${to}` : null].filter(Boolean).join(" · "),
  }
}

type Kind = "new" | "reminder"

/** One maker, one shipment: bell + push + WhatsApp, each once per (order, maker). `order_id` may be a link maker order's id (#3062). */
export async function alertMaker(container: any, makerId: string, s: SupplierShipment, kind: Kind) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const key = `dropship:${kind}:${s.order_id}:${makerId}`
  const bell = dropshipBellText(s, kind === "reminder")
  const link = dropshipOrderLink(s.order_id)

  const bellSent = await createPartnerNotification(container, {
    partner_id: makerId,
    title: bell.title,
    description: bell.description,
    url: `/orders/ship-for-sellers/${s.order_id}`,
    resource_type: "order",
    resource_id: s.order_id,
    trigger_type: kind === "new" ? "dropship.order_placed" : "dropship.order_reminder",
    idempotency_key: key,
    data: { dropship_order_id: s.order_id },
  })

  const whatsapp = await sendPartnerText(container, {
    partner_id: makerId,
    context_type: DROPSHIP_CONTEXT_TYPE,
    // Per order AND maker: two makers on one order each get their own.
    context_id: kind === "new" ? `${s.order_id}:${makerId}` : `${s.order_id}:${makerId}:reminder`,
    compose: ({ greet_name, language }: { greet_name: string; language: string }) => {
      const facts: DropshipAlertFacts = {
        greet_name,
        language,
        seller_name: s.seller_name,
        display_id: s.display_id,
        items: s.items,
        ship_to: s.ship_to,
        link,
      }
      return kind === "new" ? composeDropshipOrderMessage(facts) : composeDropshipReminder(facts)
    },
  }).catch((e: any) => ({ sent: false as const, reason: String(e?.message || e) }))

  logger.info(
    `[dropship-alert] ${kind} order=${s.order_id} maker=${makerId} bell=${bellSent} whatsapp=${
      (whatsapp as any).sent ? (whatsapp as any).via : `no (${(whatsapp as any).reason})`
    }`
  )
  return { maker_id: makerId, order_id: s.order_id, bell: bellSent, whatsapp }
}

/**
 * A buyer's order was placed: alert every maker who drop-ships a line of it.
 * Makers come from the products' drop-ship state; `loadSupplierShipments`
 * then confirms the order really is theirs to ship (channel, point, not
 * already fulfilled elsewhere).
 */
export async function alertMakersOfNewOrder(container: any, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "order",
    fields: ["id", "items.product_id"],
    filters: { id: orderId },
  })
  const productIds = Array.from(
    new Set(((orders?.[0]?.items || []) as any[]).map((i) => i?.product_id).filter(Boolean))
  )
  if (!productIds.length) return []

  const { data: products } = await query.graph({
    entity: "product",
    fields: ["id", "metadata"],
    filters: { id: productIds },
  })
  const makers = Array.from(
    new Set(
      ((products || []) as any[])
        .map((p) => readDropshipState(p?.metadata)?.supplier_partner_id)
        .filter(Boolean) as string[]
    )
  )

  const out: any[] = []
  for (const makerId of makers) {
    const [shipment] = await loadSupplierShipments(container, makerId, { orderId })
    if (!shipment || shipment.status !== "new") continue
    out.push(await alertMaker(container, makerId, shipment, "new"))
  }
  return out
}

/**
 * Orders a maker has not accepted 24 hours after they were placed get ONE
 * reminder (the WhatsApp context and the bell key make a second one a no-op).
 */
export async function remindMakersOfWaitingOrders(container: any, opts: { now?: Date } = {}) {
  const now = (opts.now ?? new Date()).getTime()
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "metadata"],
    pagination: { take: 5000 },
  })
  const makers = Array.from(
    new Set(((locations || []) as any[]).map((l) => (l?.metadata as any)?.[DROPSHIP_POINT_KEY]).filter(Boolean).map(String))
  )

  const out: any[] = []
  for (const makerId of makers) {
    const shipments = await loadSupplierShipments(container, makerId).catch(() => [])
    for (const s of shipments) {
      if (s.status !== "new") continue
      const age = now - new Date(s.created_at).getTime()
      if (age < DROPSHIP_REMINDER_AFTER_HOURS * 3600000) continue
      if (age > REMINDER_MAX_AGE_DAYS * 86400000) continue
      out.push(await alertMaker(container, makerId, s, "reminder"))
    }
  }
  return out
}
