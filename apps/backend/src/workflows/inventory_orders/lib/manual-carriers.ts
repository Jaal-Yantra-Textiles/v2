/**
 * Carriers partners can pick for an inventory-order shipment, and how each one
 * is booked.
 *
 * - API carriers (Shiprocket, Delhivery, DTDC) are booked through their API
 *   the moment the partner presses "Book".
 * - MANUAL carriers (India Post, until its API is whitelisted) are booked by
 *   staff outside the system: the partner's request becomes a
 *   `booking_pending` shipment, an admin books it on the carrier's side and
 *   fills in the AWB + label PDF, and only then does the partner see them.
 */

/** Booked by staff; no carrier API is called. */
export const MANUAL_BOOKING_CARRIERS = ["india_post"] as const

/**
 * Carriers that take the ship-from address inline on every booking (no
 * pickup-warehouse registry). Their bookings must never touch Shiprocket's
 * pickup registry: every partner shares one Shiprocket account.
 */
export const INLINE_ORIGIN_CARRIERS = ["dtdc", "bluedart"] as const

/**
 * What a partner may choose, in display order. `pickup` is about booking a
 * pickup for a shipment that already exists; India Post's pickup is chosen with
 * the booking itself (`pickup_offer` on the carriers route).
 */
export const PARTNER_SHIPMENT_CARRIERS = [
  { id: "shiprocket", label: "Shiprocket", booking: "api", rates: true, pickup: true },
  { id: "delhivery", label: "Delhivery", booking: "api", rates: false, pickup: true },
  { id: "dtdc", label: "DTDC", booking: "api", rates: false, pickup: false },
  { id: "india_post", label: "India Post", booking: "manual", rates: false, pickup: false },
] as const

const norm = (c?: string | null) => String(c || "").trim().toLowerCase()

export function isManualBookingCarrier(carrier?: string | null): boolean {
  return (MANUAL_BOOKING_CARRIERS as readonly string[]).includes(norm(carrier))
}

export function isInlineOriginCarrier(carrier?: string | null): boolean {
  return (INLINE_ORIGIN_CARRIERS as readonly string[]).includes(norm(carrier))
}

/**
 * Can a pickup be booked for this carrier's shipment through our API?
 * Shiprocket and Delhivery: yes. DTDC (no pickup API) and India Post (booked
 * by hand): no. An unknown carrier keeps the old behaviour (true), so the apps
 * only hide "Book pickup" where we KNOW it would fail.
 */
export function carrierSupportsPickup(carrier?: string | null): boolean {
  const c = String(carrier || "").trim().toLowerCase()
  const known = PARTNER_SHIPMENT_CARRIERS.find((x) => x.id === c)
  return known ? known.pickup : true
}

/**
 * Where a manual-carrier request is, in words a partner may see.
 *
 *   waiting_confirm  a booking JYT still has to finish and confirm
 *   requested        the team is booking it by hand
 *   null             not a waiting request
 *
 * `auto_booking` is the record of bot bookings made before `courier_booking`.
 */
export type PartnerBookingStage = "waiting_confirm" | "requested" | null

export function partnerBookingStage(
  shipment: { status?: string | null; metadata?: any } | null | undefined,
  hasBooking = false
): PartnerBookingStage {
  if (String(shipment?.status || "").toLowerCase() !== "booking_pending") return null
  const auto = shipment?.metadata?.auto_booking?.status
  return hasBooking || auto === "running" || auto === "booked" ? "waiting_confirm" : "requested"
}

/**
 * One open booking at a time (partner side).
 *
 * A booking is "open" from the moment it is requested until the carrier picks
 * it up: an India Post request waiting for the team, or an API booking whose
 * pickup has not happened yet. While one is open the partner cannot book
 * another — that is how a second, accidental courier booking happened on
 * inv_order_01M8DGBJ81JBJ04C7A3ATPR0TV. Once the open booking is cancelled, or
 * the goods are moving (picked up / in transit / delivered / returned), a new
 * booking is allowed again (a later part-shipment, or a rebook after RTO).
 *
 * Admins are not bound by this; only partner routes and apps use it.
 */
export const OPEN_BOOKING_STATUSES = ["booking_pending", "created", "pickup_scheduled"] as const

export type OpenBooking = {
  id: string
  carrier: string | null
  awb: string | null
  status: string
}

export function findOpenBooking(
  shipments: Array<{ id?: string; carrier?: string | null; awb?: string | null; status?: string | null; created_at?: any } | null | undefined> | null | undefined
): OpenBooking | null {
  const open = (shipments || [])
    .filter((s): s is NonNullable<typeof s> => !!s)
    .filter((s) => (OPEN_BOOKING_STATUSES as readonly string[]).includes(String(s.status || "").toLowerCase()))
    .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))
  const s = open[0]
  if (!s) return null
  return { id: String(s.id), carrier: s.carrier ?? null, awb: s.awb ?? null, status: String(s.status) }
}

/** The sentence the partner sees when a second booking is refused. */
export function openBookingMessage(open: OpenBooking): string {
  const known = PARTNER_SHIPMENT_CARRIERS.find((c) => c.id === norm(open.carrier))
  const name = known?.label || open.carrier || "a courier"
  const ref = open.awb ? ` (AWB ${open.awb})` : ""
  return `This order already has an open ${name} booking${ref}. Cancel it before booking another shipment.`
}
