import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { DROPSHIP_POINT_KEY, isDropshipPoint, readDropshipState } from "./dropship"

/**
 * #2732 — "Ship for a seller": the SUPPLIER's view of drop-ship orders.
 *
 * A producer sells a supplier's product on their own store; the supplier packs
 * and ships it. The supplier must see what to ship and where, and book the
 * label — and nothing else. Never the seller's price, the buyer's payment, the
 * buyer's email, or the seller's other lines. This file builds that narrow
 * view; the routes under `/partners/dropship-shipments` serve only it.
 *
 * Ownership is decided by the drop-ship POINT, never by product metadata alone:
 * a line belongs to this supplier only when its product's drop-ship point is a
 * real point (`metadata.dropship_supplier_partner_id`) of THIS supplier AND is
 * linked to the order's sales channel (only switching drop-ship on makes that
 * link) — the same trust rule as `orderShipFrom`.
 */

export type SupplierPoint = { id: string; name: string; channel_ids: string[] }

/** new → accepted (supplier confirmed they will pack it) → label_booked → shipped → delivered. */
export type SupplierShipmentStatus = "new" | "accepted" | "label_booked" | "shipped" | "delivered"

/** Where the supplier's "I'll pack this" lives on the order. An acknowledgement only: nothing is paid or moved by it. */
export const DROPSHIP_ACCEPT_KEY = "dropship_supplier"

/**
 * order.metadata key: makers who said no to a shared-store order (gap 3 of
 * #3096). A list, one entry per (maker, point). A declined order leaves that
 * maker's list for good — never accepted, never labelled, never owed by them —
 * and goes back to the seller (or JYT) to fulfil or move.
 */
export const DROPSHIP_DECLINES_KEY = "dropship_declines"

export type DropshipDecline = {
  partner_id: string
  location_id: string
  reason: string
  declined_at: string
}

/** PURE — the declines recorded on an order (malformed entries dropped). */
export function readDropshipDeclines(orderMetadata: any): DropshipDecline[] {
  const raw = (orderMetadata as any)?.[DROPSHIP_DECLINES_KEY]
  return (Array.isArray(raw) ? raw : []).filter(
    (d: any) => d && typeof d.partner_id === "string" && typeof d.location_id === "string"
  )
}

export type SupplierShipment = {
  order_id: string
  display_id: number | null
  created_at: string
  seller_name: string | null
  ship_from: { location_id: string; name: string }
  ship_to: {
    name: string
    company: string | null
    address_1: string | null
    address_2: string | null
    city: string | null
    province: string | null
    postal_code: string | null
    country_code: string | null
    phone: string | null
  }
  items: Array<{ title: string; variant_title: string | null; quantity: number; thumbnail: string | null }>
  status: SupplierShipmentStatus
  accepted_at: string | null
  can_accept: boolean
  can_book: boolean
  blocked_reason: string | null
  shipment: {
    fulfillment_id: string
    carrier: string | null
    awb: string | null
    tracking_url: string | null
    booked_at: string | null
    shipped_at: string | null
    delivered_at: string | null
  } | null
}

const MIXED_ORDER =
  "This order also has items that do not ship from you. The seller has to split it before you can book a label."

const latestActive = (fulfillments: any[] | null | undefined) =>
  (fulfillments || [])
    .filter((f: any) => f && !f.canceled_at)
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0] ?? null

/**
 * PURE — the supplier's view of one order, or null when nothing in it ships
 * from this supplier (or it is cancelled, or the seller already shipped it
 * from somewhere else).
 *
 * `productPoint` maps a product id to the drop-ship point its metadata claims;
 * `points` are THIS supplier's points. Prices, totals, payment and email are
 * never read from the order, so they cannot leak into the result.
 */
export function supplierShipmentFor(
  order: any,
  productPoint: Map<string, string>,
  points: SupplierPoint[],
  sellerName: string | null = null
): SupplierShipment | null {
  if (!order || order.status === "canceled" || order.canceled_at) return null
  const channel = order.sales_channel_id
  const mine = new Map(points.filter((p) => p.channel_ids.includes(channel)).map((p) => [p.id, p]))
  if (!mine.size) return null

  const items = order.items || []
  const lineLocation = (i: any) => {
    const loc = productPoint.get(i?.product_id)
    return loc && mine.has(loc) ? loc : null
  }
  const myLines = items.filter((i: any) => lineLocation(i))
  if (!myLines.length) return null
  const myPointIds = new Set(myLines.map(lineLocation))
  const point = mine.get([...myPointIds][0] as string)!

  const existing = latestActive(order.fulfillments)
  // The seller already fulfilled it from their own (or another) location:
  // it is not this supplier's to ship.
  if (existing && !mine.has(existing.location_id)) return null
  // This maker said no (#3096 gap 3): it is no longer theirs to see or ship.
  if (!existing && readDropshipDeclines(order.metadata).some((d) => d.location_id === point.id)) return null

  const mixed = myLines.length !== items.length || myPointIds.size > 1
  const data = existing?.data || {}
  const label = (existing?.labels || [])[0] || {}
  const awb = data.waybill || data.awb || data.tracking_number || label.tracking_number || null

  const acceptance = (order.metadata as any)?.[DROPSHIP_ACCEPT_KEY]
  const acceptedAt: string | null =
    acceptance && points.some((p) => p.id === acceptance.location_id) ? acceptance.accepted_at ?? null : null

  let status: SupplierShipmentStatus = acceptedAt ? "accepted" : "new"
  if (existing?.delivered_at) status = "delivered"
  else if (existing?.shipped_at) status = "shipped"
  else if (awb) status = "label_booked"
  const open = status === "new" || status === "accepted"

  const a = order.shipping_address || {}
  return {
    order_id: order.id,
    display_id: order.display_id ?? null,
    created_at: order.created_at,
    seller_name: sellerName,
    ship_from: { location_id: point.id, name: point.name },
    ship_to: {
      name: [a.first_name, a.last_name].filter(Boolean).join(" "),
      company: a.company || null,
      address_1: a.address_1 ?? null,
      address_2: a.address_2 ?? null,
      city: a.city ?? null,
      province: a.province ?? null,
      postal_code: a.postal_code ?? null,
      country_code: a.country_code ?? null,
      phone: a.phone ?? null,
    },
    items: myLines.map((i: any) => ({
      title: i.product_title || i.title || "Item",
      variant_title: i.variant_title ?? null,
      quantity: Number(i.quantity) || 0,
      thumbnail: i.thumbnail ?? null,
    })),
    status,
    accepted_at: acceptedAt,
    can_accept: !mixed && status === "new",
    can_book: !mixed && open,
    blocked_reason: mixed && open ? MIXED_ORDER : null,
    shipment: existing
      ? {
          fulfillment_id: existing.id,
          carrier: data.carrier ?? null,
          awb,
          tracking_url: data.tracking_url || label.tracking_url || null,
          booked_at: awb ? existing.created_at ?? null : null,
          shipped_at: existing.shipped_at ?? null,
          delivered_at: existing.delivered_at ?? null,
        }
      : null,
  }
}

/** This supplier's drop-ship points, with the channels each is linked to. */
export async function supplierPoints(container: any, partnerId: string): Promise<SupplierPoint[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "metadata", "sales_channels.id"],
    pagination: { take: 2000 },
  })
  return (data || [])
    .filter((l: any) => isDropshipPoint(l) && (l.metadata as any)?.[DROPSHIP_POINT_KEY] === partnerId)
    .map((l: any) => ({
      id: l.id,
      name: l.name,
      channel_ids: (l.sales_channels || []).map((c: any) => c?.id).filter(Boolean),
    }))
}

const ORDER_FIELDS = [
  "id",
  "display_id",
  "status",
  "canceled_at",
  "created_at",
  "sales_channel_id",
  "metadata",
  "items.id",
  "items.product_id",
  "items.title",
  "items.product_title",
  "items.variant_title",
  "items.quantity",
  "items.thumbnail",
  "shipping_address.first_name",
  "shipping_address.last_name",
  "shipping_address.company",
  "shipping_address.address_1",
  "shipping_address.address_2",
  "shipping_address.city",
  "shipping_address.province",
  "shipping_address.postal_code",
  "shipping_address.country_code",
  "shipping_address.phone",
  "fulfillments.id",
  "fulfillments.location_id",
  "fulfillments.created_at",
  "fulfillments.canceled_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.data",
  "fulfillments.labels.tracking_number",
  "fulfillments.labels.tracking_url",
]

/** Days back the list looks. Older drop-ship orders are long shipped. */
const LOOKBACK_DAYS = 180

/**
 * The supplier's drop-ship shipments, newest first; or, with `orderId`, just
 * that order's (an empty list when it is not theirs).
 */
export async function loadSupplierShipments(
  container: any,
  partnerId: string,
  opts: { orderId?: string } = {}
): Promise<SupplierShipment[]> {
  const points = await supplierPoints(container, partnerId)
  const channelIds = Array.from(new Set(points.flatMap((p) => p.channel_ids)))
  if (!channelIds.length) return []

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const filters: Record<string, any> = { sales_channel_id: channelIds }
  if (opts.orderId) filters.id = opts.orderId
  else filters.created_at = { $gte: new Date(Date.now() - LOOKBACK_DAYS * 86400000).toISOString() }

  const { data: orders } = await query.graph({
    entity: "order",
    fields: ORDER_FIELDS,
    filters,
    pagination: { take: 200, order: { created_at: "DESC" } },
  })
  if (!orders?.length) return []

  const pointIds = new Set(points.map((p) => p.id))
  const productIds = Array.from(
    new Set(orders.flatMap((o: any) => (o.items || []).map((i: any) => i.product_id)).filter(Boolean))
  )
  const productPoint = new Map<string, string>()
  if (productIds.length) {
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "metadata"],
      filters: { id: productIds },
    })
    for (const p of products || []) {
      const state = readDropshipState(p.metadata)
      if (state && pointIds.has(state.location_id)) productPoint.set(p.id, state.location_id)
    }
  }
  if (!productPoint.size) return []

  const sellerByChannel = new Map<string, string>()
  const { data: stores } = await query
    .graph({ entity: "store", fields: ["name", "default_sales_channel_id"], filters: { default_sales_channel_id: channelIds } })
    .catch(() => ({ data: [] }))
  for (const s of stores || []) if (s?.default_sales_channel_id) sellerByChannel.set(s.default_sales_channel_id, s.name)

  return orders
    .map((o: any) => supplierShipmentFor(o, productPoint, points, sellerByChannel.get(o.sales_channel_id) ?? null))
    .filter((s: SupplierShipment | null): s is SupplierShipment => !!s)
}

/**
 * The supplier confirms they will pack this order. Idempotent; keeps the rest
 * of the order's metadata; a no-op unless the order can be accepted.
 */
export async function acceptSupplierShipment(
  container: any,
  partnerId: string,
  shipment: SupplierShipment
): Promise<void> {
  if (!shipment.can_accept) return
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["id", "metadata"], filters: { id: shipment.order_id } })
  const metadata = { ...((data?.[0]?.metadata as any) || {}) }
  metadata[DROPSHIP_ACCEPT_KEY] = {
    partner_id: partnerId,
    location_id: shipment.ship_from.location_id,
    accepted_at: new Date().toISOString(),
  }
  const orders: any = container.resolve(Modules.ORDER)
  await orders.updateOrders(shipment.order_id, { metadata })
}
