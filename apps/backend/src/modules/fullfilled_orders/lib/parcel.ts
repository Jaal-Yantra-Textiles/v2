/**
 * Where is my parcel? PURE. One reading of a goods transfer and its courier
 * row, for the producer's design, the run page and the maker's incoming
 * fabric: every screen says the same about one box.
 *
 * The transfer's own status stays what it was: `delivered` there means a
 * person counted the box in. The courier saying "delivered" is the state
 * `delivered_not_counted`, and never moves stock.
 */
export type ParcelState =
  | "not_sent"
  | "sent"
  | "on_the_way"
  | "out_for_delivery"
  | "delivered_not_counted"
  | "received"
  | "lost"

/** Who the box goes to, as the producer may know it. */
export type ParcelTo = "you" | "next_stage" | "elsewhere"

export type Parcel = {
  transfer_id: string
  state: ParcelState
  to: ParcelTo
  /** Pieces (or metres, for fabric) sent. */
  quantity: number
  /** Counted in; null until someone counted. */
  received_quantity: number | null
  /** Handed over without a courier. */
  by_hand: boolean
  /** The maker arranged this courier themselves: we do not follow it. */
  own_courier: boolean
  carrier_name: string | null
  tracking_number: string | null
  tracking_link: string | null
  /**
   * False: "Tracking not available yet". This courier has told us nothing about
   * the box, so show the number and the link, not a state from the courier. It
   * turns true by itself with the first scan that reaches us.
   */
  tracking_available: boolean
  sent_at: string | null
  /** The courier's own word. */
  delivered_at: string | null
  received_at: string | null
  /** Only when the courier gave one. */
  expected_at: string | null
  can_count_in: boolean
  problem: "returned_to_sender" | "courier_cancelled" | "waiting_for_courier" | null
}

type TransferRow = {
  id: string
  status?: string | null
  shipment_id?: string | null
  to_location_id?: string | null
  to_order_id?: string | null
  quantity?: number | string | null
  received_quantity?: number | string | null
  shipped_at?: Date | string | null
  received_at?: Date | string | null
  created_at?: Date | string | null
}
type ShipmentRow = {
  id: string
  status?: string | null
  carrier?: string | null
  awb?: string | null
  tracking_number?: string | null
  tracking_url?: string | null
  own_courier?: boolean | null
  delivered_at?: Date | string | null
  expected_delivery_at?: Date | string | null
}

const iso = (v: Date | string | null | undefined): string | null => {
  if (!v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const FROM_COURIER: Record<string, ParcelState> = {
  booking_pending: "not_sent",
  cancelled: "not_sent",
  created: "sent",
  pickup_scheduled: "sent",
  picked_up: "on_the_way",
  in_transit: "on_the_way",
  rto: "on_the_way",
  out_for_delivery: "out_for_delivery",
  delivered: "delivered_not_counted",
}
const PROBLEM: Record<string, Parcel["problem"]> = {
  rto: "returned_to_sender",
  cancelled: "courier_cancelled",
  booking_pending: "waiting_for_courier",
}

export function parcelState(
  t: TransferRow,
  s: ShipmentRow | null | undefined,
  /** Fabric is recorded as moving before anyone has it, so with no courier it is still being prepared. */
  goods: "pieces" | "fabric" = "pieces"
): ParcelState {
  if (t.status === "delivered") {
    return Number(t.received_quantity ?? t.quantity ?? 0) > 0 || !(Number(t.quantity) > 0) ? "received" : "lost"
  }
  if (t.status === "cancelled") return "not_sent"
  // A courier row we could not read: say no more than the transfer does.
  if (t.shipment_id && !s) return t.status === "draft" ? "not_sent" : "sent"
  if (s && !s.own_courier) return FROM_COURIER[String(s.status)] ?? "sent"
  if (goods === "fabric" && !s) return "not_sent"
  return "sent"
}

/** https only, and nothing that could carry a login or script. Null = not usable. */
export function safeTrackingLink(link: string | null | undefined): string | null {
  const text = String(link ?? "").trim()
  if (!text || text.length > 500) return null
  try {
    const u = new URL(text)
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null
  } catch {
    return null
  }
}

export function readParcel(
  t: TransferRow,
  s: ShipmentRow | null | undefined,
  opts: {
    to: ParcelTo
    may_count_in: boolean
    carrierName: (carrier: string) => string
    goods?: "pieces" | "fabric"
  }
): Parcel {
  const state = parcelState(t, s, opts.goods)
  const own = !!s?.own_courier
  const open = t.status === "draft" || t.status === "in_transit"
  const waiting = s?.status === "booking_pending"
  return {
    transfer_id: t.id,
    state,
    to: opts.to,
    quantity: Number(t.quantity ?? 0),
    received_quantity: t.status === "delivered" ? Number(t.received_quantity ?? 0) : null,
    // A booked hop whose courier row was not saved is not "by hand".
    by_hand: !t.shipment_id && !(t.status === "in_transit" && !!t.shipped_at),
    own_courier: own,
    carrier_name: s?.carrier ? (own ? s.carrier : opts.carrierName(s.carrier)) : null,
    tracking_number: s?.awb ?? s?.tracking_number ?? null,
    tracking_link: safeTrackingLink(s?.tracking_url),
    // India Post has not switched tracking on for our account; other couriers report from the start.
    tracking_available: !!s && !own && !waiting && (s.carrier !== "india_post" || !["created", "pickup_scheduled"].includes(String(s.status))),
    sent_at: state === "not_sent" ? null : iso(t.shipped_at) ?? iso(t.created_at),
    delivered_at: iso(s?.delivered_at),
    received_at: iso(t.received_at),
    expected_at: open ? iso(s?.expected_delivery_at) : null,
    can_count_in: opts.may_count_in && open && !waiting && (opts.goods !== "fabric" || state !== "not_sent" || t.status === "in_transit"),
    problem: open ? PROBLEM[String(s?.status)] ?? null : null,
  }
}

/** Furthest behind first: a job of two boxes is "on the way" until both are counted. */
const ORDER: ParcelState[] = ["not_sent", "sent", "on_the_way", "out_for_delivery", "delivered_not_counted"]

/** One word for all the boxes of a job. */
export function overallState(parcels: Array<Pick<Parcel, "state">>): ParcelState {
  for (const s of ORDER) if (parcels.some((p) => p.state === s)) return s
  if (parcels.some((p) => p.state === "received")) return "received"
  return parcels.length ? "lost" : "not_sent"
}

// ─── A sample is checked only once it was seen ──────────────────────────────

export type SampleReceipt = {
  /** `not_needed`: not a sample, or its pieces go to the next maker. */
  code: "not_needed" | "received" | "not_received" | "on_the_way" | "lost_choose" | "lost_credited" | "replacement_coming"
  /** Why the sample cannot be checked or approved yet, or null. */
  why: string | null
}

const WHY: Record<SampleReceipt["code"], string | null> = {
  not_needed: null,
  received: null,
  not_received: "The sample has not reached you yet. Count the pieces in when you have them, then check them",
  on_the_way: "Part of the sample is still on its way. Count in every parcel first",
  lost_choose: "The sample was lost on the way. Choose credit or a replacement first",
  lost_credited: "The sample was lost on the way and you took it as credit, so there is no sample to approve",
  replacement_coming: "The sample was lost on the way. Count in the replacement first",
}
export const receiptOf = (code: SampleReceipt["code"]): SampleReceipt => ({ code, why: WHY[code] })

/**
 * PURE: has the producer got the sample of one maker's run? Any piece counted
 * in counts, with no other box still open. A lost box is settled by the
 * producer's choice; a replacement is read the same way, on its own run.
 */
export function sampleReceipt(input: {
  parcels: Array<Pick<Parcel, "state" | "to" | "received_quantity">>
  lost: Array<{ producer_choice?: string | null }>
}): SampleReceipt {
  const mine = input.parcels.filter((p) => p.to === "you")
  if (mine.some((p) => p.state !== "received" && p.state !== "lost")) {
    return receiptOf(mine.some((p) => p.state === "received") ? "on_the_way" : "not_received")
  }
  if (mine.some((p) => p.state === "received" && Number(p.received_quantity) > 0)) return receiptOf("received")
  if (!mine.length) return receiptOf("not_received")
  if (input.lost.some((l) => l.producer_choice === "replacement")) return receiptOf("replacement_coming")
  if (input.lost.length && input.lost.every((l) => l.producer_choice === "credit")) return receiptOf("lost_credited")
  return receiptOf("lost_choose")
}
