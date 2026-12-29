import { ContainerRegistrationKeys, generateEntityId, MedusaError } from "@medusajs/framework/utils"

import {
  capPaise,
  indiaTime,
  PARCEL_LIMIT_PAISE,
  possiblePickupDate,
  type CostBearer,
  type CourierBookingRow,
  type CourierBookingStatus,
  type PickupRules,
} from "./rules"

/**
 * Every write to `courier_booking`. A status only ever moves with a
 * conditional update, so two callers can never both take the same step.
 */

const pgOf = (container: any) => container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
const rowsOf = (r: any): any[] => r?.rows ?? []

export async function courierBookingById(container: any, id: string): Promise<CourierBookingRow> {
  const [row] = rowsOf(
    await pgOf(container).raw(`select * from courier_booking where id = ? and deleted_at is null`, [id])
  )
  if (!row) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Courier booking ${id} not found`)
  return row
}

/** The booking of each of these shipments, by shipment id. */
export async function courierBookingsOf(
  container: any,
  shipmentIds: Array<string | null | undefined>
): Promise<Map<string, CourierBookingRow>> {
  const ids = [...new Set(shipmentIds.filter(Boolean))] as string[]
  if (!ids.length) return new Map()
  const rows = rowsOf(
    await pgOf(container).raw(
      `select * from courier_booking where inventory_shipment_id = any(?) and deleted_at is null`,
      [ids]
    )
  )
  return new Map(rows.map((r) => [r.inventory_shipment_id, r]))
}

/**
 * What a partner has used of a day: the real price once known, what was set
 * aside until then. A booking that never happened frees its share; one JYT
 * confirmed counts for good, even when it is cancelled later.
 */
const usedOfDay = async (trx: any, partnerId: string, day: string): Promise<number> => {
  const [row] = rowsOf(
    await trx.raw(
      `select coalesce(sum(coalesce(price_paise, max_total_paise)), 0)::int as used
         from courier_booking
        where partner_id = ? and booking_day = ? and deleted_at is null
          and status <> 'not_booked'
          and not (status = 'cancelled' and confirmed_at is null)`,
      [partnerId, day]
    )
  )
  return Number(row.used)
}

/** One partner's bookings take turns, so two at once cannot share the same money. */
const lockDay = (trx: any, partnerId: string) =>
  trx.raw(`select pg_advisory_xact_lock(hashtext(?))`, [`india-post-day:${partnerId}`])

const overTheLimit = (quotedPaise: number | null) =>
  quotedPaise !== null && quotedPaise > PARCEL_LIMIT_PAISE
    ? `It costs ₹${quotedPaise / 100}, more than the ₹${PARCEL_LIMIT_PAISE / 100} allowed for one parcel`
    : "It is over the partner's India Post limit for today"

export type NewCourierBooking = {
  booker: string
  shipmentId: string
  orderId?: string | null
  transferId?: string | null
  runId?: string | null
  partnerId: string | null
  requestedBy?: string | null
  pickupDate: string
  /** What India Post said it costs, when it could be asked. */
  quotedPaise?: number | null
  /** A booking that can't be undone waits for a person first. */
  needsApproval?: boolean
  cost: { bearer: CostBearer | null; reason: string }
}

/**
 * Save the booking and set its money aside. Over the day's limit it is saved
 * as `not_booked`: staff book it, and the booker is never asked.
 */
export async function reserveCourierBooking(
  container: any,
  input: NewCourierBooking,
  now: Date
): Promise<CourierBookingRow> {
  const day = indiaTime(now).day
  return pgOf(container).transaction(async (trx: any) => {
    const quoted = input.quotedPaise ?? null
    let allowed = capPaise(0, quoted)
    if (input.partnerId) {
      await lockDay(trx, input.partnerId)
      allowed = capPaise(await usedOfDay(trx, input.partnerId, day), quoted)
    }
    const [row] = rowsOf(
      await trx.raw(
        `insert into courier_booking
           (id, booker, inventory_shipment_id, inventory_order_id, goods_transfer_id, production_run_id,
            partner_id, requested_by, status, pickup_date, booking_day, max_total_paise,
            quoted_paise, cost_bearer, cost_reason, error)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         returning *`,
        [
          generateEntityId("", "cbk"),
          input.booker,
          input.shipmentId,
          input.orderId ?? null,
          input.transferId ?? null,
          input.runId ?? null,
          input.partnerId,
          input.requestedBy ?? null,
          allowed > 0 ? (input.needsApproval ? "needs_approval" : "queued") : "not_booked",
          input.pickupDate,
          day,
          allowed,
          quoted,
          input.cost.bearer,
          input.cost.reason,
          allowed > 0 ? null : overTheLimit(quoted),
        ]
      )
    )
    return row
  })
}

/**
 * Staff send a booking that certainly did not happen to the booker again.
 * Only from `not_booked`: an unclear one may already be in the cart.
 */
export async function requeueNotBooked(
  container: any,
  id: string,
  booker: { id: string; needsApproval: boolean; pickup: PickupRules },
  now: Date
): Promise<CourierBookingRow | null> {
  const booking = await courierBookingById(container, id)
  const day = indiaTime(now).day
  return pgOf(container).transaction(async (trx: any) => {
    let allowed = capPaise(0, booking.quoted_paise)
    if (booking.partner_id) {
      await lockDay(trx, booking.partner_id)
      allowed = capPaise(await usedOfDay(trx, booking.partner_id, day), booking.quoted_paise)
    }
    if (allowed <= 0) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${overTheLimit(booking.quoted_paise)}. Book it by hand.`)
    }
    const [row] = rowsOf(
      await trx.raw(
        `update courier_booking
            set status = ?, booker = ?, pickup_date = ?, booking_day = ?, max_total_paise = ?, error = null,
                job_id = null, article_number = null, approved_by = null, started_at = null, finished_at = null,
                updated_at = now()
          where id = ? and status = 'not_booked' returning *`,
        [
          booker.needsApproval ? "needs_approval" : "queued",
          booker.id,
          possiblePickupDate(booking.pickup_date, booker.pickup, now),
          day,
          allowed,
          id,
        ]
      )
    )
    return row ?? null
  })
}

/** Move a booking on, only from one of `from`. Null when it was not there. */
export async function moveCourierBooking(
  container: any,
  id: string,
  from: CourierBookingStatus[],
  patch: Partial<Omit<CourierBookingRow, "id" | "created_at">>
): Promise<CourierBookingRow | null> {
  const cols = Object.keys(patch)
  const [row] = rowsOf(
    await pgOf(container).raw(
      `update courier_booking set ${cols.map((c) => `"${c}" = ?`).join(", ")}, updated_at = now()
        where id = ? and status = any(?) and deleted_at is null returning *`,
      [...cols.map((c) => (patch as any)[c]), id, from]
    )
  )
  return row ?? null
}

/** Bookings nobody has answered for, untouched for `minutes`. */
export async function waitingCourierBookings(container: any, minutes: number): Promise<CourierBookingRow[]> {
  return rowsOf(
    await pgOf(container).raw(
      `select * from courier_booking
        where status in ('queued', 'booking') and deleted_at is null
          and updated_at < now() - ? * interval '1 minute'
        order by created_at limit 100`,
      [minutes]
    )
  )
}

/** Confirm and cancel take turns on one booking. */
export const withCourierBookingLock = <T>(container: any, id: string, fn: () => Promise<T>): Promise<T> =>
  container.resolve("locking").execute(`courier-booking:${id}`, fn, { timeout: 30 })
