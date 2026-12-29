import { MedusaError } from "@medusajs/framework/utils"

/**
 * The founder's rules for India Post bookings on JYT's wallet (2026-12-29).
 * PURE: no database, no courier. Anything that decides money or what a partner
 * is told lives here.
 */

/** Per parcel, and per partner per India-time day, in paise. */
export const PARCEL_LIMIT_PAISE = 1_000_00
export const PARTNER_DAY_LIMIT_PAISE = 3_000_00

export type CourierBookingStatus =
  | "needs_approval"
  | "queued"
  | "booking"
  | "awaiting_confirmation"
  | "unclear"
  | "not_booked"
  | "confirmed"
  | "cancelled"

export type CostBearer = "jyt" | "partner"

export type CourierBookingRow = {
  id: string
  carrier: string
  booker: string
  inventory_shipment_id: string
  inventory_order_id: string | null
  goods_transfer_id: string | null
  production_run_id: string | null
  partner_id: string | null
  requested_by: string | null
  status: CourierBookingStatus
  pickup_date: string
  booking_day: string
  max_total_paise: number
  quoted_paise: number | null
  price_paise: number | null
  cost_bearer: CostBearer | null
  cost_reason: string | null
  job_id: string | null
  article_number: string | null
  booking_ref: string | null
  charged_weight: string | null
  error: string | null
  started_at: Date | string | null
  finished_at: Date | string | null
  approved_by: string | null
  confirmed_at: Date | string | null
  confirmed_by: string | null
  cancelled_at: Date | string | null
  cancelled_by: string | null
  created_at: Date | string
}

const bad = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

/** India-time date and clock of an instant ("2026-12-29", "08:59"). */
export function indiaTime(at: Date): { day: string; time: string } {
  const iso = new Date(at.getTime() + 330 * 60_000).toISOString()
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) }
}

/** What may be set aside for a parcel when `usedPaise` of the day is taken. */
export const allowancePaise = (usedPaise: number): number =>
  Math.max(0, Math.min(PARCEL_LIMIT_PAISE, PARTNER_DAY_LIMIT_PAISE - usedPaise))

/** India Post weighs and measures again, so its price may end a little above the quote. */
const QUOTE_ROOM = 1.1

/**
 * The most this parcel may cost, or 0 when staff must handle it: over a limit
 * now. With no quote, everything the limits still allow is set aside.
 */
export function capPaise(usedPaise: number, quotedPaise: number | null): number {
  const allowed = allowancePaise(usedPaise)
  if (quotedPaise === null) return allowed
  return quotedPaise > allowed ? 0 : Math.min(allowed, Math.ceil(quotedPaise * QUOTE_ROOM))
}

/* --------------------------------------------------------------- pickup */

/**
 * India Post always collects from the sender's door (founder, 2026-12-29).
 * When it can comes from the booker, so no form hardcodes it.
 */
export type PickupRules = {
  /** A pickup today must be asked for before this India-time clock. */
  today_before: string | null
  /** When the postman comes, as the courier states it. */
  windows: string[]
}

const isRealDate = (d: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d

/** The first day a pickup can still be asked for. */
export function firstPickupDate(rules: PickupRules, now: Date): string {
  const { day, time } = indiaTime(now)
  const tooLate = !!rules.today_before && time >= rules.today_before
  return tooLate ? indiaTime(new Date(now.getTime() + 24 * 60 * 60_000)).day : day
}

/** Why this pickup date cannot be booked now, or null. */
export function pickupDateProblem(date: string, rules: PickupRules, now: Date): string | null {
  const { day } = indiaTime(now)
  if (!isRealDate(date)) return "Choose a real pickup date."
  if (date < day) return "The pickup date has already passed. Choose a later day."
  if (date < firstPickupDate(rules, now)) {
    return `A pickup today must be booked before ${rules.today_before} India time. Choose a later day.`
  }
  return null
}

/** The day the postman comes. Not asked for (older apps, store orders): the first one possible. */
export function readPickupDate(date: string | null | undefined, rules: PickupRules, now: Date): string {
  const asked = String(date ?? "").trim()
  if (!asked) return firstPickupDate(rules, now)
  const problem = pickupDateProblem(asked, rules, now)
  if (problem) throw bad(problem)
  return asked
}

/** The day asked for, or the first one still possible when that has passed. */
export const possiblePickupDate = (date: string, rules: PickupRules, now: Date): string =>
  pickupDateProblem(date, rules, now) ? firstPickupDate(rules, now) : date

/** What a form needs to offer a pickup. */
export const pickupOffer = (rules: PickupRules, now: Date) => ({ first_date: firstPickupDate(rules, now), ...rules })

export type Box = { length: number; breadth: number; height: number }

/** The parcel as measured. A guessed weight would be charged as a wrong one. */
export function readParcel(input: {
  weightGrams?: number | null
  dimensionsCm?: { length?: number; breadth?: number; width?: number; height?: number } | null
}): { weightGrams: number; box: Box } {
  const d = input.dimensionsCm || {}
  const n = {
    weight: Number(input.weightGrams),
    length: Number(d.length),
    breadth: Number(d.breadth ?? d.width),
    height: Number(d.height),
  }
  const missing = Object.entries(n)
    .filter(([, v]) => !(Number.isFinite(v) && v > 0))
    .map(([k]) => k)
  if (missing.length)
    throw bad(`India Post needs the parcel's ${missing.join(", ")}. Weigh and measure the packed parcel.`)
  return { weightGrams: n.weight, box: { length: n.length, breadth: n.breadth, height: n.height } }
}

/* ------------------------------------------------------- who pays for it */

export type CostFacts =
  | { kind: "inventory_order"; buyer_partner_id: string | null; to_jyt: boolean; asked_by: string | null }
  | {
      kind: "goods_transfer"
      to_jyt: boolean
      /** The partner who hired the maker, or null. */
      producer_partner_id: string | null
      /** The partner whose own design this is; undefined when it could not be read. */
      design_owner_partner_id: string | null | undefined
      asked_by: string | null
    }

/**
 * JYT pays for goods coming to JYT or for a JYT order; a partner's own parcel
 * goes on their balance. Anything the records do not settle is null: staff say.
 */
export function decideCostBearer(f: CostFacts): { bearer: CostBearer | null; reason: string } {
  if (f.to_jyt) return { bearer: "jyt", reason: "The goods are coming to JYT." }
  if (f.kind === "inventory_order") {
    if (!f.buyer_partner_id) return { bearer: "jyt", reason: "JYT placed this order." }
    if (f.buyer_partner_id === f.asked_by) return { bearer: "partner", reason: "The partner's own order." }
    return {
      bearer: null,
      reason: "Another partner bought these goods, so the order does not say who pays the courier.",
    }
  }
  if (f.design_owner_partner_id === undefined) return { bearer: null, reason: "The design could not be read." }
  if (f.producer_partner_id) {
    if (f.producer_partner_id === f.asked_by) return { bearer: "partner", reason: "The partner's own job." }
    return { bearer: null, reason: "Another partner hired this maker, so the job does not say who pays the courier." }
  }
  if (!f.design_owner_partner_id) return { bearer: "jyt", reason: "A JYT job." }
  if (f.design_owner_partner_id === f.asked_by) return { bearer: "partner", reason: "The partner's own design." }
  return { bearer: null, reason: "The design belongs to another partner." }
}

/** Who pays, once staff answered what the records did not say. */
export function decidedBearer(
  b: Pick<CourierBookingRow, "cost_bearer" | "cost_reason" | "partner_id">,
  answer: CostBearer | undefined
): CostBearer {
  if (b.cost_bearer && answer && answer !== b.cost_bearer) throw bad(`Who pays is already decided: ${b.cost_reason}`)
  const bearer = b.cost_bearer ?? answer
  if (!bearer) throw bad(`Say who pays for this parcel. ${b.cost_reason ?? ""}`.trim())
  if (bearer === "partner" && !b.partner_id) {
    throw bad("No partner asked for this parcel, so there is no one to charge.")
  }
  return bearer
}

/* ------------------------------------------------------- what people see */

/**
 * What a partner may know. Until JYT confirms, every state reads the same:
 * never "booked" or "paid", never the cart reference or an error.
 */
export function partnerCourierBooking(b: CourierBookingRow | null | undefined) {
  if (!b) return null
  const state = b.status === "confirmed" || b.status === "cancelled" ? b.status : "waiting_confirm"
  return {
    state: state as "waiting_confirm" | "confirmed" | "cancelled",
    pickup_date: b.pickup_date,
    /** Only their own cost, and only once it is real. */
    charged_to_you: state === "confirmed" && b.cost_bearer === "partner" ? (b.price_paise ?? 0) / 100 : null,
  }
}

export const WAITING_FOR_JYT = "Waiting for JYT to confirm"

/** India Post has no way to cancel what its API booked (confirmed by them, 2026-12-29). */
const byApi = (b: CourierBookingRow) => b.booker === "api"
export const stillAtIndiaPost = (b: CourierBookingRow) => byApi(b) && !!b.article_number

export function staffCourierBooking(b: CourierBookingRow | null | undefined) {
  if (!b) return null
  const line: Record<CourierBookingStatus, string> = {
    needs_approval:
      "Approve it to book it with India Post. India Post can't cancel a parcel once it is booked this way.",
    queued: "The booking is about to start.",
    booking: byApi(b)
      ? "India Post is being asked to book it."
      : "The bot is filling the booking in. It takes about 4 minutes, longer when others are ahead of it.",
    awaiting_confirmation: byApi(b)
      ? `India Post booked it as ${b.article_number}. Check it, then confirm it here.`
      : `In JYT's India Post cart${
          b.booking_ref ? `, reference ${b.booking_ref}` : ""
        }. Finish it on India Post's site, then confirm it here.`,
    unclear: byApi(b)
      ? `No clear answer. It may be booked as ${b.article_number}: look for that number at India Post first. It will not be tried again.`
      : "No clear answer. A booking may be in the India Post cart: look there first. The bot will not try again.",
    not_booked: "Nothing was booked. Book it on India Post's site, then confirm it here.",
    confirmed: "Confirmed.",
    cancelled: stillAtIndiaPost(b)
      ? `Cancelled here only. India Post can't cancel ${b.article_number}: tell the post office, and don't hand the parcel over.`
      : "Cancelled.",
  }
  return {
    id: b.id,
    status: b.status,
    label: b.status === "confirmed" ? "Confirmed" : b.status === "cancelled" ? "Cancelled" : WAITING_FOR_JYT,
    line: line[b.status],
    error: b.error,
    booker: b.booker,
    quoted: b.quoted_paise == null ? null : b.quoted_paise / 100,
    can_approve: b.status === "needs_approval",
    pickup_date: b.pickup_date,
    price: b.price_paise == null ? null : b.price_paise / 100,
    max_total: b.max_total_paise / 100,
    cost_bearer: b.cost_bearer,
    cost_reason: b.cost_reason,
    can_charge_partner: !!b.partner_id,
    article_number: b.article_number,
    booking_ref: b.booking_ref,
    confirmed_by: b.confirmed_by,
    cancelled_by: b.cancelled_by,
    can_confirm: ["awaiting_confirmation", "unclear", "not_booked"].includes(b.status),
    can_cancel: !["booking", "cancelled"].includes(b.status),
  }
}

/** What the partner does next, once JYT has confirmed. */
export const confirmedMessage = (b: Pick<CourierBookingRow, "pickup_date" | "article_number">): string =>
  `India Post parcel ${b.article_number} is confirmed. Print the label, pack the parcel and keep it ready for the postman on ${b.pickup_date}.`
