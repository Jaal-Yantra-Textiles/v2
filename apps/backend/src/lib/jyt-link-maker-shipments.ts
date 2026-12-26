/**
 * #3062 — the MAKER's side of orders that come from a partner's dedicated
 * instance ("maker orders", `link_maker_order`).
 *
 * A maker on JYT already has "Ship for sellers" for stores that live on JYT
 * (`lib/dropship-supplier`). Orders from a dedicated instance have no order on
 * JYT at all, only the stand-in row, so they are read here and returned in the
 * SAME shape: the maker's portal and app list both kinds in one place, and the
 * same routes (`/partners/dropship-shipments/*`) serve both. An id that starts
 * `lmo_` is a maker order.
 *
 * What a maker sees: what to pack, where it goes, what THEY are paid and by
 * whom. Never the seller's selling price, the buyer's payment, or the seller's
 * balance with JYT.
 */
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { alertMaker } from "./dropship-maker-alerts"
import { makerOrderAttention } from "./jyt-link-maker-items"
import type { SupplierShipment, SupplierShipmentStatus } from "./dropship-supplier"
import {
  containerMakerOrderDeps,
  makerSideOrders,
  markMakerOrderProgress,
  type MakerLabel,
  type MakerOrderRow,
} from "./jyt-link-maker-orders"
import {
  bookingCost,
  containerLinkShippingDeps,
  linkBook,
  resolveLinkShipFrom,
  type LinkBookInput,
  type LinkShipFrom,
} from "./jyt-link-shipping"
import { resolveOriginAddress } from "../modules/shipping-providers/origin-address"
import type { Dimensions } from "../modules/shipping-providers/provider-interface"
import { resolveShippingProvider } from "../modules/shipping-providers/resolver"
import { deriveFulfillmentState } from "../workflows/orders/shiprocket-attach-awb"

export const isLinkMakerOrderId = (id: unknown) => String(id || "").startsWith("lmo_")

/** Carriers a maker may book a label with (domestic). */
export const MAKER_LABEL_CARRIERS = ["dtdc", "delhivery", "shiprocket", "bluedart"] as const

export type LinkMakerShipment = SupplierShipment & {
  /** Cash the courier collects from the buyer for this parcel, or null. Not the maker's money. */
  cod_amount: number | null
  /** `stock`: the seller bought these pieces for themselves; the parcel goes to the seller. */
  purpose: "buyer_order" | "stock"
  source: "link"
  /** The seller's own order number, as text (their instance numbers its orders, not JYT). */
  display_ref: string | null
  /** What the MAKER is paid for this order, and by whom. */
  pay: { amount: number; currency: "inr"; paid_by: "seller" | "jyt"; confirmed_at: string | null; note: string }
  /** Until a label is booked the maker can say no. */
  can_decline: boolean
  /** A booked label can be cancelled until the courier picks the parcel up. */
  can_cancel_label: boolean
  /** The parcel came back: could not be delivered (`rto`) or the buyer returned it. */
  returned: { kind: "rto" | "buyer_return"; at: string | null; reason: string | null; settled: boolean } | null
}

const STATUS: Partial<Record<MakerOrderRow["status"], SupplierShipmentStatus>> = {
  released: "new",
  accepted: "accepted",
  label_booked: "label_booked",
  shipped: "shipped",
  delivered: "delivered",
  // A parcel on its way back still reads "shipped" in the list; `returned` says the rest.
  returned: "shipped",
}

const NO_SHIP_FROM =
  "You have no ship-from location with a full address on JYT. Add one before you book a label."
const PAID_BY_SELLER =
  "The seller pays you directly for this order. Book the label only once you have been paid: booking it tells the seller and JYT that you were paid in full."
const PAID_BY_JYT = "JYT pays you for this order."

const iso = (v: unknown): string | null => (v ? new Date(v as any).toISOString() : null)
const countryCode = (c?: string | null) => {
  const v = String(c || "").trim()
  if (!v || /^india$/i.test(v)) return "in"
  return /^[a-z]{2}$/i.test(v) ? v.toLowerCase() : null
}
const rupees = (v: unknown) => {
  const n = Number((v as any)?.value ?? v)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/** PURE — one maker order, as the maker is shown it. Null for an order a maker must not see. */
export function linkMakerShipmentView(
  row: MakerOrderRow,
  sellerName: string | null,
  from: { location_id: string; name: string | null } | null
): LinkMakerShipment | null {
  const status = STATUS[row.status]
  if (!status) return null
  const to = row.ship_to || ({} as MakerOrderRow["ship_to"])
  const open = status === "new" || status === "accepted"
  const paidByJyt = row.maker_paid_by === "jyt"
  return {
    source: "link",
    order_id: row.id,
    display_id: null,
    display_ref: row.display_ref ?? null,
    created_at: iso(row.created_at) || "",
    seller_name: sellerName,
    ship_from: { location_id: from?.location_id || "", name: from?.name || "" },
    ship_to: {
      name: to.name ?? "",
      company: null,
      address_1: to.address_1 ?? null,
      address_2: to.address_2 ?? null,
      city: to.city ?? null,
      province: to.state ?? null,
      postal_code: to.pincode ?? null,
      country_code: countryCode(to.country),
      phone: to.phone ?? null,
    },
    items: (row.lines || []).map((l) => ({
      title: l.title,
      variant_title: null,
      quantity: Number(l.quantity) || 0,
      thumbnail: null,
    })),
    status,
    accepted_at: iso(row.accepted_at),
    can_accept: status === "new",
    can_book: open && !!from,
    blocked_reason: open && !from ? NO_SHIP_FROM : null,
    shipment: row.awb
      ? {
          fulfillment_id: row.id,
          carrier: row.carrier ?? null,
          awb: row.awb,
          tracking_url: row.tracking_url ?? null,
          booked_at: iso(row.metadata?.label?.booked_at),
          shipped_at: iso(row.shipped_at),
          delivered_at: iso(row.delivered_at),
        }
      : null,
    pay: {
      amount: rupees(row.maker_pay),
      currency: "inr",
      paid_by: paidByJyt ? "jyt" : "seller",
      confirmed_at: iso(row.maker_paid_confirmed_at),
      note: paidByJyt ? PAID_BY_JYT : PAID_BY_SELLER,
    },
    cod_amount: rupees(row.cod_amount) > 0 ? rupees(row.cod_amount) : null,
    purpose: row.purpose === "stock" ? "stock" : "buyer_order",
    can_decline: open,
    can_cancel_label: row.status === "label_booked" && !!row.awb,
    returned:
      row.status === "returned"
        ? {
            kind: row.return_kind === "buyer_return" ? "buyer_return" : "rto",
            at: iso(row.returned_at),
            reason: row.return_reason ?? null,
            settled: !!row.return_settled_at,
          }
        : null,
  }
}

/** Where this order's parcel leaves from: the agreement's location, else the maker's own ship-from on JYT. */
export async function resolveMakerShipFrom(container: MedusaContainer, row: MakerOrderRow): Promise<LinkShipFrom | null> {
  if (!row.from_location_id) return resolveLinkShipFrom(container, row.maker_partner_id)
  const address = await resolveOriginAddress(container, row.from_location_id)
  if (!address) return null
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "metadata"],
    filters: { id: row.from_location_id },
  })
  const loc = data?.[0]
  if (!loc) return null
  return { location_id: loc.id, name: loc.name ?? null, metadata: loc.metadata ?? null, address }
}

/** A maker's orders from instance sellers in the "Ship for sellers" shape, newest first. */
export async function loadLinkMakerShipments(
  container: MedusaContainer,
  makerPartnerId: string,
  opts: { orderId?: string } = {}
): Promise<LinkMakerShipment[]> {
  const rows = await makerSideOrders(containerMakerOrderDeps(container), makerPartnerId, { id: opts.orderId })
  if (!rows.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: sellers } = await query.graph({
    entity: "partners",
    fields: ["id", "name"],
    filters: { id: Array.from(new Set(rows.map((r) => r.partner_id))) },
  })
  const sellerName = new Map<string, string>((sellers || []).map((p: any) => [p.id, p.name]))

  const froms = new Map<string, LinkShipFrom | null>()
  const out: LinkMakerShipment[] = []
  for (const row of rows) {
    const key = row.from_location_id || ""
    if (!froms.has(key)) froms.set(key, await resolveMakerShipFrom(container, row).catch(() => null))
    const view = linkMakerShipmentView(row, sellerName.get(row.partner_id) ?? null, froms.get(key) ?? null)
    if (view) out.push(view)
  }
  return out
}

export type MakerLabelRequest = { carrier: string; weight_grams: number; dimensions_cm?: Dimensions }

const positive = (v: unknown): number | undefined => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** PURE — what the maker sent to book a label, checked. Same rules as a JYT-store drop-ship label. */
export function parseMakerLabelRequest(body: any): MakerLabelRequest {
  const carrier = String(body?.carrier || "").toLowerCase()
  if (!(MAKER_LABEL_CARRIERS as readonly string[]).includes(carrier)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Choose a carrier: ${MAKER_LABEL_CARRIERS.join(", ")}.`)
  }
  const weight = positive(body?.weight_grams)
  if (!weight) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Enter the packed parcel's weight in grams.")
  }
  const d = body?.dimensions_cm || {}
  const length = positive(d.length)
  const width = positive(d.width)
  const height = positive(d.height)
  return {
    carrier,
    weight_grams: Math.round(weight),
    dimensions_cm: length && width && height ? { length, width, height } : undefined,
  }
}

const bookInput = (row: MakerOrderRow, req: MakerLabelRequest): LinkBookInput => ({
  carrier: req.carrier,
  reference_id: row.id,
  to: row.ship_to,
  items: (row.lines || []).map((l) => ({ name: l.title, quantity: l.quantity, unit_price: Number(l.unit_price) || 0 })),
  weight_grams: req.weight_grams,
  dimensions_cm: req.dimensions_cm,
  // Paid at checkout: the parcel collects nothing. Cash on delivery: it
  // collects what the seller's server said the buyer owes.
  ...(rupees(row.cod_amount) > 0
    ? { payment_mode: "cod" as const, cod_amount: rupees(row.cod_amount) }
    : { payment_mode: "prepaid" as const }),
  sub_total: rupees(row.cod_amount) > 0 ? rupees(row.cod_amount) : rupees(row.maker_pay),
})

/** What this carrier would charge for the parcel, or null when it cannot say. Asked before the seller's money is set aside. */
export async function quoteMakerCourier(
  container: MedusaContainer,
  row: MakerOrderRow,
  from: LinkShipFrom,
  req: MakerLabelRequest
): Promise<number | null> {
  try {
    const provider = await resolveShippingProvider(container, req.carrier)
    const { amount } = await bookingCost(provider, undefined, { origin: from.address.pincode, input: bookInput(row, req) })
    return amount
  } catch {
    return null
  }
}

/**
 * Book the parcel with the carrier, on JYT's courier account, from the maker's
 * address. Runs the SAME booking code as every link label (lane, pickup point,
 * cost) but records NO `link_shipment`: that table feeds the seller's monthly
 * bill, and this parcel's courier cost is taken from their deposit instead. A
 * row there would charge them twice.
 */
export async function bookMakerCarrierLabel(
  container: MedusaContainer,
  row: MakerOrderRow,
  from: LinkShipFrom,
  req: MakerLabelRequest
): Promise<MakerLabel> {
  const real = containerLinkShippingDeps(container)
  const { shipment } = await linkBook(
    {
      ...real,
      shipFrom: async () => from,
      shipments: {
        list: async () => [],
        create: async (made) => ({ id: "", ...made }),
        update: async (_id, patch) => patch as any,
      },
    },
    { partner_id: row.partner_id, audience: row.instance_audience, api_url: "" },
    bookInput(row, req)
  )
  if (!shipment.awb) {
    throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `${req.carrier} took the booking but gave no waybill number.`)
  }
  return {
    carrier: shipment.carrier,
    awb: shipment.awb,
    tracking_url: shipment.tracking_url,
    label_url: shipment.label_url,
    provider_refs: shipment.provider_refs,
    courier_cost: shipment.amount,
    weight_grams: req.weight_grams,
  }
}

/** Undo a carrier booking (the label workflow's compensation). Says so loudly when the carrier refuses. */
export async function cancelMakerCarrierLabel(container: MedusaContainer, label: Pick<MakerLabel, "carrier" | "awb" | "provider_refs">) {
  if (!label?.awb) return
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const provider = await resolveShippingProvider(container, label.carrier)
    const out = await provider.cancelShipment({ awb: label.awb, provider_refs: label.provider_refs ?? undefined })
    if (!out?.success) throw new Error("carrier did not confirm the cancel")
  } catch (e: any) {
    logger.error(
      `[maker-label] ${label.carrier} AWB ${label.awb} was booked, then the order could not be updated, and the booking could NOT be cancelled: ${e?.message}. Cancel it by hand.`
    )
  }
}

/** Cancel a booking with the carrier and THROW when it will not: the caller then keeps the label as it was. */
export async function cancelMakerCarrierBooking(
  container: MedusaContainer,
  label: Pick<MakerLabel, "carrier" | "awb" | "provider_refs">
) {
  if (!label?.awb) return
  let ok = false
  let why = "the courier did not confirm"
  try {
    const provider = await resolveShippingProvider(container, label.carrier)
    const out = await provider.cancelShipment({ awb: label.awb, provider_refs: label.provider_refs ?? undefined })
    ok = !!out?.success
  } catch (e: any) {
    why = String(e?.message || e)
  }
  if (!ok) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `The courier would not cancel label ${label.awb} (${why}). The label stands; nothing was changed.`
    )
  }
}

/** The booked label for a maker order (a URL, or the carrier's PDF payload). */
export async function makerOrderLabelFile(container: MedusaContainer, row: MakerOrderRow) {
  if (!row.awb || !row.carrier) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No label booked yet")
  const stored = row.metadata?.label || {}
  try {
    const provider = await resolveShippingProvider(container, row.carrier)
    const label = await provider.getLabel({ awb: row.awb, provider_refs: stored.provider_refs ?? undefined })
    return {
      label_url: label.label_url || stored.label_url || "",
      tracking_number: row.awb,
      packing_slip: (label as any).raw ?? (label as any).data ?? null,
    }
  } catch (e) {
    if (stored.label_url) return { label_url: stored.label_url, tracking_number: row.awb, packing_slip: null }
    throw e
  }
}

/**
 * Tell each maker about this seller's orders that are theirs to ship now
 * (bell, push, WhatsApp). Once per (order, maker) however often it runs, and
 * best-effort: an order is never held up because a message could not go.
 */
export async function alertMakersOfReleasedOrders(container: MedusaContainer, sellerPartnerId: string) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  try {
    const deps = containerMakerOrderDeps(container)
    const waiting = await deps.orders.list({ partner_id: sellerPartnerId, status: "released" })
    const sent: string[] = []
    for (const row of waiting) {
      const [view] = await loadLinkMakerShipments(container, row.maker_partner_id, { orderId: row.id })
      if (!view) continue
      const ref = String(row.display_ref || row.reference_id).replace(/^#/, "")
      await alertMaker(container, row.maker_partner_id, { ...view, display_id: ref as any }, "new")
      sent.push(row.id)
    }
    return sent
  } catch (e: any) {
    logger.warn(`[maker-order-alert] seller ${sellerPartnerId}: ${e?.message || e}`)
    return []
  }
}

/** After this many days a silent order is staff's to deal with; the maker is not written to again. */
const REMINDER_MAX_AGE_DAYS = 7

/**
 * A maker who has not answered an order a day after it reached them gets ONE
 * reminder (bell, push, WhatsApp; the bell key and the WhatsApp context make
 * a second one a no-op). The same day the order shows up for JYT staff
 * (`?attention=true`), who can answer in the maker's place.
 */
export async function remindSilentMakers(container: MedusaContainer, opts: { now?: Date } = {}) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const at = opts.now ?? new Date()
  const deps = containerMakerOrderDeps(container)
  const silent = (await deps.orders.list({ status: "released" })).filter(
    (r) =>
      makerOrderAttention(r, at) === "maker_silent" &&
      at.getTime() - new Date(r.released_at as any).getTime() <= REMINDER_MAX_AGE_DAYS * 86_400_000
  )
  const reminded: string[] = []
  for (const row of silent) {
    try {
      const [view] = await loadLinkMakerShipments(container, row.maker_partner_id, { orderId: row.id })
      if (!view) continue
      const ref = String(row.display_ref || row.reference_id).replace(/^#/, "")
      await alertMaker(container, row.maker_partner_id, { ...view, display_id: ref as any }, "reminder")
      reminded.push(row.id)
    } catch (e: any) {
      logger.warn(`[maker-order-reminder] ${row.id}: ${e?.message || e}`)
    }
  }
  return reminded
}

const MAX_TRACKED_PER_RUN = 200

/** PURE — the carrier says the parcel is going back to the sender ("RTO In Transit", "Returned to origin"). */
export const isReturningToSender = (status: unknown) =>
  /\brto\b|return(ed|ing)?\s+to\s+(origin|sender|shipper)/i.test(String(status || ""))

/** Ask the carrier about every booked, undelivered maker order and move it on (shipped, delivered). */
export async function syncMakerOrderTracking(container: MedusaContainer) {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const deps = containerMakerOrderDeps(container)
  const open = (await deps.orders.list({ status: ["label_booked", "shipped"] }))
    .filter((r) => r.awb && r.carrier)
    .slice(0, MAX_TRACKED_PER_RUN)
  let advanced = 0
  for (const row of open) {
    try {
      const provider = await resolveShippingProvider(container, row.carrier!)
      const tracking = await provider.track({ awb: row.awb!, provider_refs: row.metadata?.label?.provider_refs ?? undefined })
      const state = deriveFulfillmentState(
        tracking?.current_status_code != null ? Number(tracking.current_status_code) : undefined,
        tracking?.current_status
      )
      const after = await markMakerOrderProgress(deps, row, isReturningToSender(tracking?.current_status) ? "rto" : state)
      if (after.status !== row.status) advanced++
    } catch (e: any) {
      logger.warn(`[maker-order-tracking] AWB ${row.awb} failed: ${e?.message || e}`)
    }
  }
  if (open.length) logger.info(`[maker-order-tracking] checked=${open.length} advanced=${advanced}`)
  return { checked: open.length, advanced }
}
