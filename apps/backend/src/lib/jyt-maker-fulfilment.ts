/**
 * #3062 — on a partner's DEDICATED INSTANCE: products that a maker on JYT
 * makes and ships.
 *
 * The instance has no makers of its own. A product here is marked with the id
 * of a maker agreement kept on JYT (`product.metadata.jyt_maker_item_id`).
 * When a buyer orders it, the instance tells JYT over the link
 * (`POST /link/maker-orders`), JYT shows it to the maker once the seller's
 * balance covers it, and the instance reads back how it is going
 * (`GET /link/maker-orders/:reference`).
 *
 * The order itself is the outbox: what was sent and what JYT last answered
 * live on `order.metadata.jyt_maker`. A send that fails stays `pending` and a
 * job tries again every few minutes; JYT recognises a repeat by the order id,
 * so trying again can never make a second maker order. No new table.
 *
 * Everything here is a no-op where the link is not set up (JYT itself).
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"

import { isLinkConfigured, JytLinkError, linkRequest } from "./jyt-link"
import { isCodOrder } from "../modules/shipping-providers/shiprocket/payment-mode"
import { reportOrderReferral } from "./jyt-order-referral"
import { attachExternalAwb } from "../workflows/orders/external-awb"
import { ensureOrderFulfillment } from "../workflows/orders/fulfillment-context"
import { syncOrderShipmentTrackingWorkflow } from "../workflows/orders/sync-order-shipment-tracking"

/** `product.metadata` key: the id of the maker agreement on JYT. */
export const MAKER_ITEM_KEY = "jyt_maker_item_id"
/** `product.metadata` key: what the agreement was when the product was marked (title, maker), for display only. */
export const MAKER_ITEM_INFO_KEY = "jyt_maker_item"
/** `order.metadata` key: what was sent to JYT and what it last answered. */
export const MAKER_STATE_KEY = "jyt_maker"

type Request = typeof linkRequest

export type MakerHubOrder = {
  id: string
  maker_partner_id: string
  status: string
  maker_paid_by: "partner" | "jyt"
  maker_paid_confirmed_at: string | null
  needs: number
  carrier: string | null
  awb: string | null
  tracking_url: string | null
  /** The agreements this parcel holds: which of the order's lines are in it. */
  item_ids: string[]
  /** The maker said no (JYT shows the order as canceled). */
  declined_at: string | null
  decline_reason: string | null
  /** The parcel came back: could not be delivered, or the buyer returned it. */
  return_kind: "rto" | "buyer_return" | null
}

export type MakerOrderState = {
  /** pending: not yet received by JYT. sent: JYT has it. refused: JYT will not take it as it is. canceled: withdrawn. */
  state: "pending" | "sent" | "refused" | "canceled"
  attempts: number
  last_error: string | null
  last_tried_at: string | null
  sent_at: string | null
  checked_at: string | null
  /** The order also has lines the seller ships: the maker's lines get a parcel of their own. */
  mixed: boolean
  orders: MakerHubOrder[]
  /** Per JYT order: the fulfilment here that carries its parcel, and the waybill last written on it. */
  parcels?: Record<string, { fulfillment_id: string; awb: string }>
  /** Why the buyer's tracking could not be set on this order, if it could not. */
  fulfilment_error?: string | null
}

const iso = () => new Date().toISOString()

/** PURE — the lines of an order a JYT maker ships, and whether the order has other lines too. */
export function makerLinesOf(order: any, makerItemByProduct: Map<string, string>) {
  const quantities = new Map<string, number>()
  let other = 0
  for (const item of order?.items || []) {
    const itemId = makerItemByProduct.get(item?.product_id)
    const quantity = Number(item?.detail?.quantity ?? item?.quantity) || 0
    if (!itemId) other++
    else if (quantity > 0) quantities.set(itemId, (quantities.get(itemId) ?? 0) + quantity)
  }
  const lines = Array.from(quantities, ([item_id, quantity]) => ({ item_id, quantity }))
  return { lines, mixed: lines.length > 0 && other > 0 }
}

/** PURE — the txnid of a buyer payment that went through JYT's PayU, if there was one. JYT checks it; it is only a pointer. */
export function linkPayuTxnidOf(order: any): string | undefined {
  for (const pc of order?.payment_collections || []) {
    for (const p of pc?.payments || []) {
      if (String(p?.provider_id || "").includes("jyt-link-payu") && p?.data?.txnid) return String(p.data.txnid)
    }
  }
  return undefined
}

const orderTotal = (order: any) => {
  const n = Number(order?.total?.value ?? order?.total?.numeric ?? order?.total)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/** PURE — what the instance sends JYT for this order. No price, no maker, no ship-from: those are JYT's. */
export function makerOrderRequest(order: any, lines: Array<{ item_id: string; quantity: number }>) {
  const a = order?.shipping_address || {}
  const txnid = linkPayuTxnidOf(order)
  const clean = (v: unknown) => {
    const s = String(v ?? "").trim()
    return s || undefined
  }
  return {
    reference_id: String(order.id),
    display_ref: order.display_id != null ? `#${order.display_id}` : undefined,
    ...(txnid ? { payment_txnid: txnid } : {}),
    // Cash on delivery: the maker's parcel collects what the buyer owes.
    ...(isCodOrder(order) && orderTotal(order) > 0 ? { cod_amount: orderTotal(order) } : {}),
    to: {
      name: [a.first_name, a.last_name].filter(Boolean).join(" ").trim(),
      phone: String(a.phone ?? "").trim(),
      address_1: String(a.address_1 ?? "").trim(),
      ...(clean(a.address_2) ? { address_2: clean(a.address_2) } : {}),
      city: String(a.city ?? "").trim(),
      state: String(a.province ?? "").trim(),
      pincode: String(a.postal_code ?? "").trim(),
      ...(clean(a.country_code) ? { country: clean(a.country_code) } : {}),
    },
    lines,
  }
}

const hubOrder = (o: any): MakerHubOrder => ({
  id: String(o.id),
  maker_partner_id: String(o.maker_partner_id),
  status: String(o.status),
  maker_paid_by: o.maker_paid_by === "jyt" ? "jyt" : "partner",
  maker_paid_confirmed_at: o.maker_paid_confirmed_at ?? null,
  needs: Number(o.needs) || 0,
  carrier: o.carrier ?? null,
  awb: o.awb ?? null,
  tracking_url: o.tracking_url ?? null,
  item_ids: Array.isArray(o.item_ids)
    ? o.item_ids.map(String)
    : Array.from(new Set(((o.lines as any[]) || []).map((l) => String(l?.item_id)).filter(Boolean))),
  declined_at: o.declined_at ?? null,
  decline_reason: o.decline_reason ?? null,
  return_kind: o.return_kind === "rto" || o.return_kind === "buyer_return" ? o.return_kind : null,
})

/** A link error JYT will answer the same way next time: the order as sent is wrong (bad address, paused agreement). */
const isRefusal = (e: unknown) =>
  e instanceof JytLinkError && [400, 403, 404, 409, 422].includes(e.status)

/** PURE — the state after one try at sending. */
export function stateAfterSend(
  prev: MakerOrderState | null | undefined,
  outcome: { orders: any[] } | { error: unknown },
  mixed: boolean,
  at: string = iso()
): MakerOrderState {
  const base: MakerOrderState = {
    state: "pending",
    attempts: (prev?.attempts ?? 0) + 1,
    last_error: null,
    last_tried_at: at,
    sent_at: prev?.sent_at ?? null,
    checked_at: prev?.checked_at ?? null,
    mixed,
    orders: prev?.orders ?? [],
  }
  if ("orders" in outcome) {
    return { ...base, state: "sent", sent_at: at, checked_at: at, orders: (outcome.orders || []).map(hubOrder) }
  }
  const message = String((outcome.error as any)?.message || outcome.error || "JYT could not be reached")
  return { ...base, state: isRefusal(outcome.error) ? "refused" : "pending", last_error: message.slice(0, 500) }
}

/** PURE — what the seller is told about an order's maker shipping. */
export function makerShippingSummary(state: MakerOrderState | null | undefined) {
  if (!state) return { ships_from_maker: false as const }
  const waiting = state.orders.filter((o) => o.status === "awaiting_funds")
  const unpaid = state.orders.filter(
    (o) => o.maker_paid_by === "partner" && !o.maker_paid_confirmed_at && !["canceled", "awaiting_funds"].includes(o.status)
  )
  return {
    ships_from_maker: true as const,
    state: state.state,
    last_error: state.last_error,
    attempts: state.attempts,
    sent_at: state.sent_at,
    checked_at: state.checked_at,
    mixed: state.mixed,
    /** The maker cannot see the order yet: your balance with JYT does not cover it. */
    waiting_for_balance: waiting.length > 0,
    balance_needed: Math.round(waiting.reduce((s, o) => s + o.needs, 0) * 100) / 100,
    /** You pay this maker directly and they have not yet booked a label: pay them, they ship once paid. */
    pay_the_maker: unpaid.length > 0,
    /** A maker said no: these lines are yours to ship, or choose another maker for the product. */
    declined: state.orders.filter((o) => o.declined_at).map((o) => ({ id: o.id, reason: o.decline_reason })),
    /** A parcel came back (could not be delivered, or the buyer returned it). JYT settles what it costs. */
    returned: state.orders.filter((o) => o.status === "returned").map((o) => ({ id: o.id, kind: o.return_kind })),
    orders: state.orders,
    fulfilment_error: state.fulfilment_error ?? null,
  }
}

export const COD_MIXED_NOT_SENT =
  "This cash-on-delivery order also has items you ship yourself, so it was not sent to the maker. Ship all of it yourself."

const ORDER_FIELDS = [
  "id",
  "display_id",
  "total",
  "status",
  "canceled_at",
  "created_at",
  "metadata",
  "items.id",
  "items.product_id",
  "items.quantity",
  "items.detail.quantity",
  "items.detail.fulfilled_quantity",
  "shipping_address.first_name",
  "shipping_address.last_name",
  "shipping_address.address_1",
  "shipping_address.address_2",
  "shipping_address.city",
  "shipping_address.province",
  "shipping_address.postal_code",
  "shipping_address.country_code",
  "shipping_address.phone",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.data",
  "fulfillments.id",
  "fulfillments.data",
  "fulfillments.created_at",
  "fulfillments.canceled_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
]

async function makerItemsOfProducts(container: MedusaContainer, productIds: string[]) {
  const map = new Map<string, string>()
  const ids = Array.from(new Set(productIds.filter(Boolean)))
  if (!ids.length) return map
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: ids } })
  for (const p of data || []) {
    const itemId = (p?.metadata as any)?.[MAKER_ITEM_KEY]
    if (itemId) map.set(p.id, String(itemId))
  }
  return map
}

async function loadOrders(container: MedusaContainer, filters: Record<string, unknown>, take = 1) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: ORDER_FIELDS,
    filters,
    pagination: { take, order: { created_at: "DESC" } },
  })
  return (data || []) as any[]
}

const stateOf = (order: any): MakerOrderState | null => (order?.metadata as any)?.[MAKER_STATE_KEY] ?? null

/** Write the state, keeping whatever else is on the order's metadata NOW (not what was read earlier). */
async function saveState(container: MedusaContainer, orderId: string, state: MakerOrderState) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id: orderId } })
  const orders: any = container.resolve(Modules.ORDER)
  await orders.updateOrders(orderId, { metadata: { ...((data?.[0]?.metadata as any) || {}), [MAKER_STATE_KEY]: state } })
  return state
}

/**
 * Put each maker's parcel on the buyer's order here, so the buyer gets the
 * tracking and the usual shipped / delivered mails.
 *
 * When the whole order is one maker's, the order's one fulfilment carries the
 * parcel. Otherwise (the seller ships some lines, or two makers ship) each
 * maker's lines get a fulfilment of their own. Never throws: the reason is
 * kept on the state. A waybill that changed (the label was cancelled and
 * booked again) is written over the old one on the same fulfilment.
 */
async function reflectOnOrder(container: MedusaContainer, order: any, state: MakerOrderState): Promise<string | null> {
  const live = state.orders.filter((o) => o.status !== "canceled")
  const whole = !state.mixed && live.length === 1
  const parcels = { ...(state.parcels || {}) }
  state.parcels = parcels
  const active = (order.fulfillments || []).filter((f: any) => !f.canceled_at)
  const awbOf = (f: any) => String(f?.data?.waybill || f?.data?.tracking_number || "")
  const makerItems = whole
    ? new Map<string, string>()
    : await makerItemsOfProducts(container, (order.items || []).map((i: any) => i.product_id))
  let problem: string | null = null

  for (const parcel of live) {
    if (!parcel.awb || !parcel.carrier) continue
    try {
      const known = parcels[parcel.id]
      let fulfillment = active.find((f: any) => awbOf(f) === parcel.awb) ?? null
      if (!fulfillment) {
        let fulfillmentId: string | undefined = known && active.some((f: any) => f.id === known.fulfillment_id)
          ? known.fulfillment_id
          : undefined
        if (!fulfillmentId) {
          if (whole) {
            // The seller already shipped it some other way: leave their parcel alone.
            if (active.some((f: any) => awbOf(f))) continue
            fulfillmentId = active[0]?.id ?? (await ensureOrderFulfillment(container, order.id))
          } else {
            const itemIds = (order.items || [])
              .filter((i: any) => parcel.item_ids.includes(String(makerItems.get(i.product_id) ?? "")))
              .map((i: any) => i.id)
            const left = (order.items || []).filter(
              (i: any) =>
                itemIds.includes(i.id) &&
                (Number(i.detail?.quantity ?? i.quantity) || 0) > (Number(i.detail?.fulfilled_quantity) || 0)
            )
            // The seller already fulfilled these lines themselves: leave it.
            if (!left.length) continue
            fulfillmentId = await ensureOrderFulfillment(container, order.id, { itemIds })
          }
        }
        await attachExternalAwb(container, {
          orderId: order.id,
          fulfillmentId: fulfillmentId!,
          awb: parcel.awb,
          carrier: parcel.carrier,
          trackingUrl: parcel.tracking_url ?? undefined,
          markShipped: false,
          // The waybill we last wrote here was cancelled on JYT before this one was booked.
          ...(known && known.fulfillment_id === fulfillmentId && known.awb !== parcel.awb
            ? { replacesCanceledAwb: known.awb }
            : {}),
          notes: "Booked by the maker, through JYT",
        })
        fulfillment = active.find((f: any) => f.id === fulfillmentId) ?? { id: fulfillmentId }
      }
      parcels[parcel.id] = { fulfillment_id: fulfillment.id, awb: parcel.awb }
      const reached = parcel.status === "delivered" ? "Delivered" : parcel.status === "shipped" ? "In Transit" : null
      const already = parcel.status === "delivered" ? fulfillment.delivered_at : fulfillment.shipped_at
      if (reached && !already) {
        await syncOrderShipmentTrackingWorkflow(container).run({
          input: {
            tracking: { carrier: parcel.carrier, awb: parcel.awb, current_status: reached },
            fulfillment_id: fulfillment.id,
            notify_customer: true,
          } as any,
        })
      }
    } catch (e: any) {
      problem = String(e?.message || e).slice(0, 500)
    }
  }
  return problem
}

/** Send one order's maker lines to JYT (or send them again). Returns the new state, or null when nothing in it ships from a maker. */
export async function sendMakerOrder(container: MedusaContainer, orderId: string, request: Request = linkRequest) {
  if (!isLinkConfigured()) return null
  const [order] = await loadOrders(container, { id: orderId })
  if (!order || order.status === "canceled" || order.canceled_at) return null
  const { lines, mixed } = makerLinesOf(
    order,
    await makerItemsOfProducts(container, (order.items || []).map((i: any) => i.product_id))
  )
  if (!lines.length) return null
  let outcome: { orders: any[] } | { error: unknown }
  if (isCodOrder(order) && mixed) {
    // The maker's parcel would collect the whole order's cash while part of it
    // ships from here. Not sent: said once, in words, and never retried.
    outcome = { error: new JytLinkError(422, COD_MIXED_NOT_SENT) }
  } else {
    try {
      outcome = await request<{ orders: any[] }>("/link/maker-orders", { body: makerOrderRequest(order, lines) })
      // A cash-on-delivery sale has no payment to mark when it is placed: its
      // maker order exists only now. Tell JYT the referral code it arrived with.
      await reportOrderReferral(container, order, request)
    } catch (error) {
      outcome = { error }
    }
  }
  return saveState(container, order.id, stateAfterSend(stateOf(order), outcome, mixed))
}

/** Ask JYT how an order already sent is going, and put the maker's parcel on the buyer's order. */
export async function refreshMakerOrder(container: MedusaContainer, orderId: string, request: Request = linkRequest) {
  if (!isLinkConfigured()) return null
  const [order] = await loadOrders(container, { id: orderId })
  const prev = stateOf(order)
  if (!order || !prev || prev.state !== "sent") return prev
  let answer: { orders: any[] }
  try {
    answer = await request<{ orders: any[] }>(`/link/maker-orders/${encodeURIComponent(order.id)}`)
  } catch (e: any) {
    return saveState(container, order.id, { ...prev, last_error: String(e?.message || e).slice(0, 500), last_tried_at: iso() })
  }
  const next: MakerOrderState = {
    ...prev,
    last_error: null,
    checked_at: iso(),
    orders: (answer.orders || []).map(hubOrder),
  }
  next.fulfilment_error = await reflectOnOrder(container, order, next)
  return saveState(container, order.id, next)
}

/** The buyer's order was cancelled here: withdraw it on JYT. A parcel already booked stays, and says so. */
export async function withdrawMakerOrder(container: MedusaContainer, orderId: string, request: Request = linkRequest) {
  if (!isLinkConfigured()) return null
  const [order] = await loadOrders(container, { id: orderId })
  const prev = stateOf(order)
  if (!order || !prev) return null
  // Never reached JYT: nothing to withdraw there.
  if (prev.state !== "sent") return saveState(container, order.id, { ...prev, state: "canceled", last_error: null })
  try {
    const out = await request<{ orders: any[] }>("/link/maker-orders/cancel", { body: { reference_id: order.id } })
    const kept = (out.orders || []).filter((o) => o.canceled === false)
    return saveState(container, order.id, {
      ...prev,
      state: kept.length ? "sent" : "canceled",
      last_error: kept.length ? String(kept[0].reason || "The maker has already booked this parcel.") : null,
      checked_at: iso(),
      orders: (out.orders || []).map(hubOrder),
    })
  } catch (e: any) {
    // Still `sent`: the job sees a cancelled order that JYT still holds, and tries again.
    return saveState(container, order.id, { ...prev, last_error: String(e?.message || e).slice(0, 500), last_tried_at: iso() })
  }
}

/**
 * The buyer returned what the maker shipped: tell JYT, so the return is
 * settled there (return courier, the maker's pay). Refunding the buyer is done
 * here on the seller's server, as for any order.
 */
export async function reportMakerOrderReturn(
  container: MedusaContainer,
  orderId: string,
  reason: string | null,
  request: Request = linkRequest
) {
  if (!isLinkConfigured()) throw notOnAnInstance()
  const [order] = await loadOrders(container, { id: orderId })
  const prev = stateOf(order)
  if (!order || !prev || prev.state !== "sent") {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "No JYT maker shipped anything on this order.")
  }
  const out = await request<{ orders: any[] }>("/link/maker-orders/return", {
    body: { reference_id: order.id, ...(reason ? { reason } : {}) },
  })
  const refused = (out.orders || []).filter((o) => o.recorded === false)
  if (refused.length && refused.length === (out.orders || []).length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, String(refused[0].reason_not || "Nothing was sent yet."))
  }
  return saveState(container, order.id, { ...prev, checked_at: iso(), orders: (out.orders || []).map(hubOrder) })
}

/** One order, whatever it needs next: send, send again, withdraw, or read its progress. */
export async function syncMakerOrder(container: MedusaContainer, orderId: string, request: Request = linkRequest) {
  if (!isLinkConfigured()) return null
  const [order] = await loadOrders(container, { id: orderId })
  if (!order) return null
  const state = stateOf(order)
  const canceled = order.status === "canceled" || !!order.canceled_at
  if (canceled) return state && state.state !== "canceled" ? withdrawMakerOrder(container, orderId, request) : state
  if (!state || state.state === "pending") return sendMakerOrder(container, orderId, request)
  if (state.state === "sent") return refreshMakerOrder(container, orderId, request)
  return state
}

const DONE = new Set(["delivered", "canceled", "returned"])
const LOOKBACK_DAYS = 30
const MAX_PER_RUN = 300

/**
 * The job: every recent order that ships from a maker and is not finished.
 * Catches an order whose first send never happened at all (the process died
 * before it), as well as one that failed.
 */
export async function sweepMakerOrders(container: MedusaContainer, request: Request = linkRequest) {
  if (!isLinkConfigured()) return { checked: 0, failed: 0 }
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const orders = await loadOrders(
    container,
    { created_at: { $gte: new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString() } },
    MAX_PER_RUN
  )
  const makerItems = await makerItemsOfProducts(
    container,
    orders.flatMap((o) => (o.items || []).map((i: any) => i.product_id))
  )
  let checked = 0
  let failed = 0
  for (const order of orders) {
    const state = stateOf(order)
    const canceled = order.status === "canceled" || !!order.canceled_at
    if (!state && (canceled || !makerLinesOf(order, makerItems).lines.length)) continue
    if (state?.state === "refused" || state?.state === "canceled") continue
    if (state?.state === "sent" && !canceled && state.orders.length && state.orders.every((o) => DONE.has(o.status))) continue
    checked++
    try {
      const after = await syncMakerOrder(container, order.id, request)
      if (after?.last_error) failed++
    } catch (e: any) {
      failed++
      logger.warn(`[jyt-maker] order ${order.id}: ${e?.message || e}`)
    }
  }
  if (checked) logger.info(`[jyt-maker] checked=${checked} failed=${failed}`)
  return { checked, failed }
}

const notOnAnInstance = () =>
  new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    "Products that a JYT maker ships are for stores on a dedicated server. This store runs on JYT: use drop-ship instead."
  )

/** The seller's maker agreements on JYT (what a product here can be marked with), read over the link. */
export async function availableMakerItems(request: Request = linkRequest) {
  if (!isLinkConfigured()) throw notOnAnInstance()
  const { items } = await request<{ items: any[] }>("/link/maker-items")
  return (items || []).filter((i) => i.status === "active")
}

/** PURE — what a product says about its maker. */
export function productMakerItem(metadata: any): { item_id: string; title: string | null; maker_partner_id: string | null } | null {
  const id = metadata?.[MAKER_ITEM_KEY]
  if (!id) return null
  const info = metadata?.[MAKER_ITEM_INFO_KEY] || {}
  return { item_id: String(id), title: info.title ?? null, maker_partner_id: info.maker_partner_id ?? null }
}

/** Mark a product as made and shipped by a JYT maker (an agreement id), or clear the mark with null. */
export async function setProductMakerItem(
  container: MedusaContainer,
  productId: string,
  itemId: string | null,
  request: Request = linkRequest
) {
  if (!isLinkConfigured()) throw notOnAnInstance()
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: productId } })
  if (!data?.[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product not found")
  const metadata = { ...((data[0].metadata as any) || {}) }
  if (itemId) {
    const item = (await availableMakerItems(request)).find((i) => i.id === itemId)
    if (!item) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "That is not one of your active maker agreements on JYT. Ask JYT to set one up for this item."
      )
    }
    metadata[MAKER_ITEM_KEY] = item.id
    metadata[MAKER_ITEM_INFO_KEY] = { title: item.title, maker_partner_id: item.maker_partner_id }
  } else {
    // Explicit nulls: a metadata update merges, so a removed key would come back.
    metadata[MAKER_ITEM_KEY] = null
    metadata[MAKER_ITEM_INFO_KEY] = null
  }
  // Through the product workflow, as drop-ship does (`lib/dropship`), so the
  // usual product-updated handling runs.
  await updateProductsWorkflow(container).run({ input: { products: [{ id: productId, metadata }] } })
  // Read it back: a save that reports success and keeps nothing would send no order to JYT, silently.
  const { data: saved } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: productId } })
  const after = productMakerItem(saved?.[0]?.metadata)
  if ((after?.item_id ?? null) !== (itemId ?? null)) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "The product could not be saved. Try again.")
  }
  return after
}

/** One order's maker shipping, as stored. */
export async function readMakerShipping(container: MedusaContainer, orderId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id: orderId } })
  return makerShippingSummary(stateOf(data?.[0]))
}
