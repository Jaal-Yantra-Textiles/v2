/**
 * The no-sign-in order page a partner opens from the order email
 * (`/order-link/:token`). Pure pieces, so they are tested without a browser.
 */
import { EMPTY_PARCEL, isParcelReady, parcelBody, type IndiaPostParcel, type IndiaPostPickupOffer } from "./india-post-parcel"

export const ORDER_LINK_ACTIONS = ["confirm", "cancel", "ship"] as const
export type OrderLinkAction = (typeof ORDER_LINK_ACTIONS)[number]

export type OrderLinkOrder = {
  ref: string
  status: string
  is_sample: boolean
  lines: { title: string; amount: string }[]
  total: string | null
  place: string | null
  /** Courier bookings that are not cancelled. No tracking number while our team is still booking it. */
  shipments: {
    carrier: string
    /** Absent on older servers. */
    carrier_name?: string
    tracking_number: string | null
    tracking_url?: string | null
    status?: string
    status_label?: string
  }[]
  cancellation_reason: string | null
  can: Record<OrderLinkAction, boolean>
}

export type OrderLinkView = {
  state: "live" | "expired" | "revoked" | "gone"
  expires_at: string | null
  order: OrderLinkOrder | null
}

/**
 * Which choice the page opens on. The email's buttons carry `?action=`; it
 * only chooses what is SHOWN. Nothing is sent until the partner presses the
 * button on the page: mail scanners open every link in an email.
 */
export const actionFromQuery = (search: string): OrderLinkAction | null => {
  const v = new URLSearchParams(search).get("action")
  return (ORDER_LINK_ACTIONS as readonly string[]).includes(v ?? "") ? (v as OrderLinkAction) : null
}

/** The order's state in the partner's words. */
export const orderLinkStatus = (status: string): { label: string; color: "orange" | "green" | "blue" | "red" | "grey" } => {
  switch (status) {
    case "Pending":
      return { label: "Waiting for you to confirm", color: "orange" }
    case "Processing":
    case "Ready for Delivery":
      return { label: "Confirmed", color: "green" }
    case "Shipped":
      return { label: "Sent", color: "blue" }
    case "Partial":
      return { label: "Partly delivered", color: "blue" }
    case "Delivered":
      return { label: "Delivered", color: "green" }
    case "Cancelled":
      return { label: "Cancelled", color: "red" }
    default:
      return { label: status, color: "grey" }
  }
}

/** Why a choice is closed, or null when it is open. */
export const orderLinkClosedWhy = (action: OrderLinkAction, order: Pick<OrderLinkOrder, "status" | "can">): string | null => {
  if (order.can[action]) return null
  if (order.status === "Cancelled") return "This order is cancelled."
  if (action === "confirm") return "This order is already confirmed."
  if (action === "cancel") return "This order is already confirmed, so it cannot be cancelled here. Reply to the email and we will help."
  if (order.status === "Pending") return "Please confirm the order first."
  if (order.status === "Delivered") return "This order has already been delivered."
  // Ship books a courier on our account, so this page books one, once.
  return "A courier is already booked for this order. If something is wrong with it, reply to the email."
}

/* ------------------------------------------------------------------ Ship */

/** One courier the Ship form offers: the portal's own list, from the server. */
export type OrderLinkCarrier = {
  id: string
  label: string
  /** `manual`: our team books it (India Post). `api`: booked at once. */
  booking: "api" | "manual"
  rates: boolean
  pickup: boolean
  pickup_offer?: IndiaPostPickupOffer
}

export type OrderLinkRate = { courier_id: number | string; courier_name: string; amount: number; estimated_days?: number; is_recommended?: boolean }

/** What the partner typed. All strings, as inputs hold them. */
export type OrderLinkShipForm = {
  carrier: string
  weight: string
  length: string
  breadth: string
  height: string
  courier: string
  pickupDate: string
  pickupTime: string
  declaredValue: string
  ewayBill: string
  notes: string
  parcel: IndiaPostParcel
}

export const EMPTY_SHIP_FORM: OrderLinkShipForm = {
  carrier: "",
  weight: "",
  length: "",
  breadth: "",
  height: "",
  courier: "",
  pickupDate: "",
  pickupTime: "14:00",
  declaredValue: "",
  ewayBill: "",
  notes: "",
  parcel: EMPTY_PARCEL,
}

const NOTES_MAX = 500
const pos = (v: string) => (Number(v) > 0 ? Number(v) : undefined)

/** Can the summary be shown? The server checks everything again. */
export const orderLinkShipReady = (f: OrderLinkShipForm, c: OrderLinkCarrier | undefined): boolean => {
  if (!c) return false
  if (c.pickup_offer) return isParcelReady(f.parcel, c.pickup_offer)
  return true
}

/**
 * The booking request, field for field what the portal's own Ship form sends
 * for the same choices, plus `confirmed`: the partner has seen the summary.
 */
export const orderLinkShipBody = (f: OrderLinkShipForm, c: OrderLinkCarrier): Record<string, unknown> => {
  const dims = { length: pos(f.length), breadth: pos(f.breadth), height: pos(f.height) }
  const sized = Object.fromEntries(Object.entries(dims).filter(([, v]) => v !== undefined))
  const measured = {
    ...(pos(f.weight) ? { weight_grams: pos(f.weight) } : {}),
    ...(Object.keys(sized).length ? { dimensions_cm: sized } : {}),
  }
  if (c.booking === "manual") {
    const notes = f.notes.trim().slice(0, NOTES_MAX)
    return {
      carrier: c.id,
      ...(c.pickup_offer ? parcelBody(f.parcel, c.pickup_offer) : measured),
      ...(notes ? { notes } : {}),
      confirmed: true,
    }
  }
  return {
    carrier: c.id,
    ...measured,
    ...(f.courier && c.rates ? { preferred_courier_id: f.courier } : {}),
    ...(f.pickupDate && c.pickup ? { pickup_date: f.pickupDate, pickup_time: f.pickupTime || "14:00" } : {}),
    ...(pos(f.declaredValue) ? { declared_value: pos(f.declaredValue) } : {}),
    ...(f.ewayBill.trim() ? { eway_bill: f.ewayBill.trim() } : {}),
    confirmed: true,
  }
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`

/**
 * What the partner reads before the courier is booked: courier, cost, parcel,
 * pickup. Nothing is booked until they press the button under it.
 */
export const orderLinkShipSummary = (
  f: OrderLinkShipForm,
  c: OrderLinkCarrier,
  known: { rates?: OrderLinkRate[] | null; indiaPostPrice?: number | null } = {}
): { label: string; value: string }[] => {
  const body = orderLinkShipBody(f, c) as any
  const rate = (known.rates ?? []).find((r) => String(r.courier_id) === f.courier)
  const cost = c.pickup_offer
    ? known.indiaPostPrice != null
      ? rupees(known.indiaPostPrice)
      : "We could not get the price just now."
    : rate
      ? rupees(rate.amount)
      : "The courier's price for this parcel. It is not shown before booking."
  const d = body.dimensions_cm
  const parcel = [body.weight_grams ? `${body.weight_grams} g` : null, d ? [d.length, d.breadth, d.height].map((v) => v ?? "?").join(" × ") + " cm" : null].filter(Boolean).join(" · ")
  return [
    { label: "Courier", value: rate ? `${c.label} · ${rate.courier_name}` : c.label },
    { label: "Cost", value: cost },
    { label: "Parcel", value: parcel || "The order's usual weight and size" },
    { label: "Pickup", value: body.pickup_date ? [body.pickup_date, body.pickup_time].filter(Boolean).join(" at ") : "Not booked now" },
    ...(body.declared_value ? [{ label: "Declared value", value: rupees(body.declared_value) }] : []),
    ...(body.eway_bill ? [{ label: "E-way bill", value: String(body.eway_bill) }] : []),
    ...(body.notes ? [{ label: "Notes", value: String(body.notes) }] : []),
  ]
}
