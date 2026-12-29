import type { ShipmentAddress } from "../../modules/shipping-providers/provider-interface"
import {
  buildIndiaPostBookingRequest,
  getIndiaPostJob,
  indiaPostAddressProblem,
  IndiaPostProxyError,
  parseIndiaPostJob,
  readIndiaPostProxyConfig,
  startIndiaPostBooking,
  type IndiaPostProxyConfig,
} from "../../workflows/inventory_orders/lib/india-post-proxy"
import type { Box, PickupRules } from "./rules"

/**
 * The one seam between a partner's India Post booking and whatever makes it.
 * Today that is our browser bot. When India Post opens its API to us, the
 * client in `modules/shipping-providers/india-post` gets an implementation of
 * this and nothing else changes: not the form, the limits, who pays, or the
 * record.
 */

export type BookingRequest = {
  from: ShipmentAddress
  to: ShipmentAddress
  weightGrams: number
  box: Box
  /** YYYY-MM-DD, India time. */
  pickupDate: string
  maxTotalPaise: number
}

export type BookingResult =
  | { state: "working" }
  | {
      state: "in_cart"
      articleNumber: string
      bookingRef: string | null
      pricePaise: number | null
      chargedWeight: string | null
    }
  /** Certain that nothing was booked. */
  | { state: "not_booked"; error: string }
  /** Anything else. Never retried. */
  | { state: "unclear"; error: string }

export interface IndiaPostBooker {
  id: string
  pickup: PickupRules
  /** Give up waiting for an answer after this long. */
  giveUpMs: number
  addressProblem(address: ShipmentAddress | undefined, who: string): string | null
  /** Ask once. Never throws: what went wrong is the result. */
  start(
    request: BookingRequest
  ): Promise<{ state: "started"; jobId: string } | Exclude<BookingResult, { state: "working" }>>
  /** Read a started booking. Throws only when the booker could not be asked. */
  check(jobId: string): Promise<BookingResult>
}

/** A run takes ~3.5 minutes and runs queue behind each other: room for about 15. */
export const INDIA_POST_JOB_GIVE_UP_MS = 60 * 60 * 1000

export function indiaPostBot(
  config: IndiaPostProxyConfig,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): IndiaPostBooker {
  const fromError = (e: any): { state: "not_booked" | "unclear"; error: string } =>
    e instanceof IndiaPostProxyError && e.outcome === "failed"
      ? { state: "not_booked", error: e.message }
      : { state: "unclear", error: String(e?.message || e).slice(0, 500) }
  return {
    id: "bot",
    pickup: { today_before: "09:00", windows: ["10:00-15:00"] },
    giveUpMs: INDIA_POST_JOB_GIVE_UP_MS,
    addressProblem: indiaPostAddressProblem,
    async start(r) {
      try {
        const body = buildIndiaPostBookingRequest({ ...r, maxTotal: r.maxTotalPaise / 100 })
        return { state: "started", jobId: (await startIndiaPostBooking(config, body, opts)).jobId }
      } catch (e) {
        return fromError(e)
      }
    },
    async check(jobId) {
      const job = await getIndiaPostJob(config, jobId, opts)
      if (!job) return { state: "unclear", error: "The India Post bot does not know this job" }
      if (job.status === "queued" || job.status === "running") return { state: "working" }
      try {
        const b = parseIndiaPostJob(job)
        return {
          state: "in_cart",
          articleNumber: b.articleNumber,
          bookingRef: b.bookingRef,
          pricePaise: b.total == null ? null : Math.round(b.total * 100),
          chargedWeight: b.chargedWeight,
        }
      } catch (e) {
        return fromError(e)
      }
    },
  }
}

/** Null when nothing can book for us: then staff book India Post by hand, as before. */
export function indiaPostBooker(env: Record<string, string | undefined> = process.env): IndiaPostBooker | null {
  const config = readIndiaPostProxyConfig(env)
  return config ? indiaPostBot(config) : null
}
