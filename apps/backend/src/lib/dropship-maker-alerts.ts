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
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { createPartnerNotification } from "./notifications/create-partner-notification"
import { DROPSHIP_POINT_KEY, readDropshipState } from "./dropship"
import { loadSupplierShipments, type SupplierShipment } from "./dropship-supplier"
import { sendPartnerText } from "../workflows/whatsapp/send-partner-text"
import { emailDropshipMaker } from "./dropship-maker-email"
import { newOrderButtons } from "./dropship-whatsapp-actions"
import { sellerPartnerOfChannel } from "./dropship-maker-actions"
import { alertAdmin } from "./payments/purchase-bill-payu"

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
    // #3096 — Accept / Decline / Open right under the message (inside the
    // 24-hour window; outside it the template carries the link instead).
    buttons: newOrderButtons(s.order_id),
  }).catch((e: any) => ({ sent: false as const, reason: String(e?.message || e) }))

  // #3096 — the new order by email too (links to the signed-in portal page).
  const emailed =
    kind === "new"
      ? await emailDropshipMaker(container, makerId, "new", {
          seller_name: s.seller_name,
          display_id: s.display_id,
          order_id: s.order_id,
          items: s.items,
          ship_to: s.ship_to,
          order_url: link,
        })
      : []

  logger.info(
    `[dropship-alert] ${kind} order=${s.order_id} maker=${makerId} bell=${bellSent} whatsapp=${
      (whatsapp as any).sent ? (whatsapp as any).via : `no (${(whatsapp as any).reason})`
    } email=${emailed.length}`
  )
  return { maker_id: makerId, order_id: s.order_id, bell: bellSent, whatsapp, emailed }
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

/**
 * Where a cancelled order's courier label stands, at the maker's point.
 *
 * - "open": a waybill is still on a fulfilment there. Cancelling the order (and
 *   its manual-option fulfilment) does NOT void it at the courier — only the
 *   admin `cancel-shipment` route does — so the booking is still live.
 * - "cancelled": no live waybill, but `cancel-shipment` left a record of one.
 * - "none": no label was ever booked there.
 */
export type CancelledOrderLabel = { state: "none" | "cancelled" | "open"; awb: string | null }

const liveAwbOf = (f: any): string | null => {
  const d = f?.data || {}
  const a = d.waybill || d.awb || d.tracking_number || (f?.labels || [])[0]?.tracking_number || null
  return a ? String(a) : null
}

/** PURE — see `CancelledOrderLabel`. */
export function cancelledOrderLabel(fulfillments: any[], locationId: string): CancelledOrderLabel {
  let open: string | null = null
  let voided: string | null = null
  for (const f of fulfillments || []) {
    if (f?.location_id !== locationId) continue
    const live = liveAwbOf(f)
    if (live) open = live
    const records = Array.isArray(f?.data?.cancelled_shipments) ? f.data.cancelled_shipments : []
    for (const r of records) if (r?.awb) voided = String(r.awb)
  }
  if (open) return { state: "open", awb: open }
  if (voided) return { state: "cancelled", awb: voided }
  return { state: "none", awb: null }
}

/**
 * PURE — which maker a cancelled order belonged to, and at which point.
 *
 * The acceptance stamp first; then the fixed-pay snapshot (written when a label
 * is booked, even with no Accept — Book label is allowed while the order is
 * "new"); then a fulfilment at a point one of the order's drop-ship products
 * ships from.
 */
export function cancelledOrderMaker(
  metadata: any,
  fulfillments: any[],
  productStates: Array<{ supplier_partner_id: string; location_id: string } | null>
): { partner_id: string; location_id: string } | null {
  for (const key of ["dropship_supplier", "dropship_supplier_pay"]) {
    const m = metadata?.[key]
    if (m && typeof m.partner_id === "string" && typeof m.location_id === "string") {
      return { partner_id: m.partner_id, location_id: m.location_id }
    }
  }
  const fLocations = new Set((fulfillments || []).map((f: any) => f?.location_id).filter(Boolean))
  for (const st of productStates) {
    if (st && fLocations.has(st.location_id)) return { partner_id: st.supplier_partner_id, location_id: st.location_id }
  }
  return null
}

/** PURE — what the maker is told when an order they took on is cancelled. */
export function composeDropshipCancelled(
  f: Pick<DropshipAlertFacts, "greet_name" | "language" | "seller_name" | "display_id" | "items"> & {
    awb: string | null
    label_state?: CancelledOrderLabel["state"]
  }
): string {
  const items = f.items.map(itemLine).join(", ")
  const state = f.label_state ?? (f.awb ? "cancelled" : "none")
  if (f.language === "english") {
    return [
      `Hello ${f.greet_name}, order ${ref(f)} for ${seller(f)} was CANCELLED. Please do not ship it: ${items}.`,
      "",
      state === "open"
        ? `The courier booking (AWB ${f.awb}) is still open. JYT or the seller will cancel it. Do not hand the parcel to the courier.`
        : state === "cancelled"
          ? `The courier label (AWB ${f.awb}) was cancelled too. Do not hand the parcel to the courier.`
          : "No courier label had been booked.",
      "Nothing is owed for this order.",
    ].join("\n")
  }
  return [
    `Namaste ${f.greet_name} ji, ${seller(f)} ka order ${ref(f)} CANCEL ho gaya hai. Kripya ise ship mat kijiye: ${items}.`,
    "",
    state === "open"
      ? `Courier booking (AWB ${f.awb}) abhi khuli hai. JYT ya seller ise cancel karenge. Parcel courier ko mat dijiye.`
      : state === "cancelled"
        ? `Courier label (AWB ${f.awb}) bhi cancel ho gaya hai. Parcel courier ko mat dijiye.`
        : "Koi courier label book nahi hua tha.",
    "Is order ka koi payment nahi banta.",
  ].join("\n")
}

/** PURE — the bell/push text for a cancelled order. */
export function dropshipCancelledBellText(f: {
  seller_name: string | null
  display_id: number | null
  awb: string | null
  label_state?: CancelledOrderLabel["state"]
}) {
  const state = f.label_state ?? (f.awb ? "cancelled" : "none")
  return {
    title: `Order ${ref(f)} was cancelled — don't ship it`,
    description:
      state === "open"
        ? `${seller(f)} · The courier booking (AWB ${f.awb}) is still open; JYT or the seller will cancel it. Do not hand the parcel to the courier.`
        : state === "cancelled"
          ? `${seller(f)} · The label (AWB ${f.awb}) was cancelled too. Do not hand the parcel to the courier.`
          : `${seller(f)} · No label had been booked. Nothing is owed for this order.`,
  }
}

/** Order metadata stamp: the cancel notices went out (so a re-fired event sends nothing). */
export const DROPSHIP_CANCEL_ALERTED_KEY = "dropship_cancel_alerted"

/**
 * A shared-store order was cancelled (gap 1 of #3096). If a maker had taken it
 * on — accepted it, or booked its label without accepting — tell them once on
 * every channel (bell + push, WhatsApp, email), truthfully about the label:
 * still open at the courier, cancelled there, or never booked.
 *
 * A live waybill on a cancelled order also costs money and can still be picked
 * up, so staff and the seller are told once to cancel it. Nothing here cancels
 * at the courier: that stays the admin `cancel-shipment` route's job.
 *
 * A maker who never touched the order is not messaged: it simply leaves their
 * list, and a tap on its old "Accept" button answers that it is gone.
 */
export async function alertMakerOfCancelledOrder(container: any, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "display_id",
      "status",
      "canceled_at",
      "sales_channel_id",
      "metadata",
      "items.product_id",
      "items.title",
      "items.product_title",
      "items.variant_title",
      "items.quantity",
      "fulfillments.location_id",
      "fulfillments.canceled_at",
      "fulfillments.data",
      "fulfillments.labels.tracking_number",
    ],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order || !(order.status === "canceled" || order.canceled_at)) return null
  if ((order.metadata as any)?.[DROPSHIP_CANCEL_ALERTED_KEY]) return null

  const productIds = Array.from(new Set(((order.items || []) as any[]).map((i) => i?.product_id).filter(Boolean)))
  const { data: products } = productIds.length
    ? await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: productIds } })
    : { data: [] }
  const states = ((products || []) as any[]).map((p) => readDropshipState(p?.metadata))
  const fulfillments = (order.fulfillments || []) as any[]
  const owner = cancelledOrderMaker(order.metadata, fulfillments, states as any)
  if (!owner) return null
  const makerId = owner.partner_id
  const locationId = owner.location_id
  const label = cancelledOrderLabel(fulfillments, locationId)
  const awb = label.awb

  // Stamp first: the event may fire again; every channel below is best-effort once.
  await container
    .resolve(Modules.ORDER)
    .updateOrders(orderId, {
      metadata: { [DROPSHIP_CANCEL_ALERTED_KEY]: { partner_id: makerId, label: label.state, at: new Date().toISOString() } },
    })
    .catch(() => undefined)

  const mine = new Set(
    ((products || []) as any[]).filter((p) => readDropshipState(p?.metadata)?.location_id === locationId).map((p) => p.id)
  )
  const items = ((order.items || []) as any[])
    .filter((i) => mine.has(i?.product_id))
    .map((i) => ({ title: i.product_title || i.title || "Item", variant_title: i.variant_title ?? null, quantity: Number(i.quantity) || 0 }))

  const { data: stores } = await query
    .graph({ entity: "store", fields: ["name", "default_sales_channel_id"], filters: { default_sales_channel_id: order.sales_channel_id } })
    .catch(() => ({ data: [] }))
  const sellerName: string | null = stores?.[0]?.name ?? null
  const facts = { seller_name: sellerName, display_id: order.display_id ?? null, awb, label_state: label.state }
  const bell = dropshipCancelledBellText(facts)

  const bellSent = await createPartnerNotification(container, {
    partner_id: makerId,
    title: bell.title,
    description: bell.description,
    url: `/orders/ship-for-sellers`,
    resource_type: "order",
    resource_id: orderId,
    trigger_type: "dropship.order_cancelled",
    idempotency_key: `dropship:cancelled:${orderId}:${makerId}`,
    data: { dropship_order_id: orderId },
  })
  const whatsapp = await sendPartnerText(container, {
    partner_id: makerId,
    context_type: DROPSHIP_CONTEXT_TYPE,
    context_id: `${orderId}:${makerId}:cancelled`,
    compose: ({ greet_name, language }) => composeDropshipCancelled({ greet_name, language, ...facts, items }),
  }).catch((e: any) => ({ sent: false as const, reason: String(e?.message || e) }))
  const emailed = await emailDropshipMaker(container, makerId, "cancelled", {
    seller_name: sellerName,
    display_id: order.display_id ?? null,
    order_id: orderId,
    items,
    order_url: dropshipOrderLink(orderId),
    awb,
    label_open: label.state === "open",
  })

  // A live waybill on a cancelled order: the people who can void it are told once.
  let awbFlagged = false
  if (label.state === "open") {
    const orderRef = order.display_id != null ? `#${order.display_id}` : orderId
    const sellerId = await sellerPartnerOfChannel(container, order.sales_channel_id).catch(() => null)
    if (sellerId) {
      await createPartnerNotification(container, {
        partner_id: sellerId,
        title: `Order ${orderRef} is cancelled but its courier booking is still open`,
        description: `AWB ${awb} was booked by the maker and is still live at the courier. Ask JYT to cancel it so it is not picked up or charged.`,
        url: `/orders/${orderId}`,
        resource_type: "order",
        resource_id: orderId,
        trigger_type: "dropship.cancelled_awb_open",
        idempotency_key: `dropship:cancelled-awb-open:${orderId}`,
      })
    }
    await alertAdmin(
      container,
      `Cancelled order ${orderRef} still has a live courier booking`,
      `AWB ${awb} (drop-ship maker ${makerId}) was not cancelled at the courier. Cancel it from the order's fulfilment ` +
        `(cancel shipment) so it is not picked up or charged. The maker has been told not to hand it over.` +
        (sellerId ? ` Seller ${sellerId} has been told.` : "")
    )
    awbFlagged = true
  }

  container
    .resolve(ContainerRegistrationKeys.LOGGER)
    ?.info?.(
      `[dropship-alert] cancelled order=${orderId} maker=${makerId} label=${label.state} awb=${awb ?? "-"} bell=${bellSent} whatsapp=${
        (whatsapp as any).sent ? (whatsapp as any).via : `no (${(whatsapp as any).reason})`
      } email=${emailed.length} awb_flagged=${awbFlagged}`
    )
  return { maker_id: makerId, order_id: orderId, awb, label_state: label.state, bell: bellSent, whatsapp, emailed, awb_flagged: awbFlagged }
}
