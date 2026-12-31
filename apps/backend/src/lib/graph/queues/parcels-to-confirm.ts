import { asArray } from "../builder"
import type { NodeItem, SpineContext } from "../types"

/**
 * PARCELS TO MARK DELIVERED (#2858).
 *
 * A parcel on Delhivery, DTDC or Shiprocket closes itself: a webhook or a
 * poller reads the carrier and moves the fulfilment to delivered, which is
 * what sends the buyer the delivered mail (and a sample's "ready to produce"
 * mail). Nothing reads India Post, or any carrier typed in by hand — those
 * parcels sit at "shipped" for ever unless a person marks them delivered
 * (orders #5022 and #5027, December 2026). This box is where they wait.
 *
 * Read-only. Marking delivered stays a person's decision.
 */

/** Carriers something of ours reads until the parcel is delivered. */
export const SELF_CLOSING_CARRIERS = ["delhivery", "dtdc", "shiprocket"] as const

const DAY_MS = 24 * 60 * 60 * 1000

/** PURE — the carrier a fulfilment was sent with, lower case, "" if unknown. */
export const parcelCarrier = (f: any): string =>
  String(f?.data?.carrier || f?.data?.external_attachment?.carrier || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")

/** PURE — the waybill, from the fulfilment or its first label. */
export const parcelWaybill = (f: any): string | null => {
  const fromData = String(f?.data?.waybill || f?.data?.tracking_number || "").trim()
  if (fromData) return fromData
  const label = asArray<any>(f?.labels).find((l) => String(l?.tracking_number || "").trim())
  return label ? String(label.tracking_number).trim() : null
}

/** PURE — India Post article numbers are 2 letters, 9 digits, "IN". */
export const looksLikeIndiaPost = (f: any): boolean => {
  const carrier = parcelCarrier(f)
  if (carrier === "india_post" || carrier === "indiapost") return true
  if (carrier) return false
  if (/^[A-Z]{2}\d{9}IN$/i.test(parcelWaybill(f) || "")) return true
  return asArray<any>(f?.labels).some((l) => /indiapost\.gov\.in/i.test(String(l?.tracking_url || "")))
}

/** PURE — what to call the carrier on the board. */
export const parcelCarrierName = (f: any): string => {
  if (looksLikeIndiaPost(f)) return "India Post"
  const carrier = parcelCarrier(f)
  if (!carrier) return "Carrier not recorded"
  return carrier.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

/**
 * PURE — a parcel that has left, has not arrived, and that nothing of ours
 * will ever close. An unknown carrier counts: we cannot be reading a carrier
 * we do not know.
 */
export const needsDeliveryByHand = (f: any): boolean => {
  if (!f || !f.shipped_at || f.delivered_at || f.canceled_at) return false
  return !(SELF_CLOSING_CARRIERS as readonly string[]).includes(parcelCarrier(f))
}

/** PURE — whole days since it shipped; null when the date cannot be read. */
export const daysOnTheWay = (f: any, now = Date.now()): number | null => {
  const t = f?.shipped_at ? new Date(f.shipped_at).getTime() : NaN
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / DAY_MS)) : null
}

/**
 * PURE — past the day a parcel should have landed: a week inside India, three
 * weeks abroad (letter post to Europe took about that in December 2026).
 * An unknown destination is treated as abroad, the slower of the two.
 */
export const isParcelLate = (f: any, countryCode: unknown, now = Date.now()): boolean => {
  const days = daysOnTheWay(f, now)
  if (days === null) return false
  return days > (String(countryCode || "").toLowerCase() === "in" ? 7 : 21)
}

export type ParcelRow = {
  fulfillment: any
  order: { id: string; display_id?: number | null; email?: string | null; country_code?: string | null } | null
}

/** PURE — the rows as board items, longest on the way first. */
export const parcelItems = (rows: ParcelRow[], now = Date.now()): NodeItem[] =>
  [...rows]
    .sort((a, b) => (daysOnTheWay(b.fulfillment, now) ?? -1) - (daysOnTheWay(a.fulfillment, now) ?? -1))
    .map(({ fulfillment: f, order }) => {
      const days = daysOnTheWay(f, now)
      const late = isParcelLate(f, order?.country_code, now)
      const country = String(order?.country_code || "").toUpperCase()
      return {
        id: f.id,
        label: order?.display_id ? `Order #${order.display_id}` : order?.id || f.id,
        sublabel: [
          parcelCarrierName(f),
          parcelWaybill(f),
          days === null ? null : days === 0 ? "sent today" : `sent ${days} day${days === 1 ? "" : "s"} ago`,
          country ? `to ${country}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        status: late ? "check it arrived" : "on the way",
        href: order?.id ? `/orders/${order.id}` : null,
        props: [
          { key: "buyer", value: order?.email || "—" },
          { key: "why", value: "nothing tracks this carrier, so it is marked delivered by hand" },
        ],
        remove: null,
      } as NodeItem
    })

export const resolveParcelsToConfirm = async ({ scope }: SpineContext) => {
  const query: any = scope.resolve("query")
  // `data` is JSONB and cannot be filtered on: pull the open fulfilments and
  // narrow in memory, as the carrier pollers do.
  const { data: open } = await query.graph({
    entity: "fulfillment",
    fields: ["id", "data", "shipped_at", "delivered_at", "canceled_at", "labels.tracking_number", "labels.tracking_url"],
    filters: { delivered_at: null, canceled_at: null },
  })
  const parcels = asArray<any>(open).filter(needsDeliveryByHand)
  if (!parcels.length) return { count: 0, items: [] as NodeItem[], summary: "every parcel is tracked or has arrived" }

  const { data: links } = await query.graph({
    entity: "order_fulfillment",
    fields: ["order_id", "fulfillment_id"],
    filters: { fulfillment_id: parcels.map((f) => f.id) },
  })
  const orderIdOf = new Map(asArray<any>(links).map((l) => [l.fulfillment_id, l.order_id]))
  const orderIds = [...new Set([...orderIdOf.values()].filter(Boolean))] as string[]
  const { data: orders } = orderIds.length
    ? await query.graph({
        entity: "order",
        fields: ["id", "display_id", "email", "shipping_address.country_code"],
        filters: { id: orderIds },
      })
    : { data: [] }
  const orderById = new Map(asArray<any>(orders).map((o) => [o.id, o]))

  const now = Date.now()
  const rows: ParcelRow[] = parcels.map((f) => {
    const o = orderById.get(orderIdOf.get(f.id))
    return {
      fulfillment: f,
      order: o ? { id: o.id, display_id: o.display_id, email: o.email, country_code: o.shipping_address?.country_code } : null,
    }
  })
  const late = rows.filter((r) => isParcelLate(r.fulfillment, r.order?.country_code, now)).length
  return {
    count: rows.length,
    summary: late ? `${late} should have arrived by now` : "sent on a carrier we cannot track",
    items: parcelItems(rows, now),
  }
}
