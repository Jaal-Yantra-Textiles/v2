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
import { readIndiaPostSettings } from "../india-post/settings"
import { indiaPostApi } from "./api-booker"
import type { Box, PickupRules } from "./rules"

/**
 * The one seam between a partner's India Post booking and whatever makes it.
 * Today that is our browser bot. India Post's own API (`api-booker.ts`) is the
 * other one, off until its settings are there. The form, the limits, who pays
 * and the record are the same for both.
 */

export type BookingRequest = {
  from: ShipmentAddress
  to: ShipmentAddress
  weightGrams: number
  box: Box
  /** YYYY-MM-DD, India time. */
  pickupDate: string
  maxTotalPaise: number
  /** Our booking id, for India Post's own reference field. */
  reference: string
  /** A tracking number of ours for this booking. Each call uses one up. */
  takeNumber(): Promise<string>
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
  /** Final: India Post has it, and it can't be undone. */
  | { state: "booked"; articleNumber: string; pricePaise: number; note: string | null }
  /** Certain that nothing was booked. */
  | { state: "not_booked"; error: string }
  /** Anything else. Never retried. */
  | { state: "unclear"; error: string }

export interface IndiaPostBooker {
  id: "bot" | "api"
  /** Booking is final here, so a person at JYT says yes to each one first. */
  needsApproval: boolean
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
  /** The label PDF of a finished booking, where the booker can make one. */
  label?(request: BookingRequest, articleNumber: string, pricePaise: number): Promise<Buffer>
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
    needsApproval: false,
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

type Env = Record<string, string | undefined>

/**
 * The booker that made (or will make) this booking. Never the one switched on
 * today: a booking asked for under one must not be finished by the other.
 */
export function indiaPostBookerById(id: string, env: Env = process.env): IndiaPostBooker | null {
  if (id === "api") {
    const settings = readIndiaPostSettings(env)
    return settings?.booking ? indiaPostApi(settings) : null
  }
  const config = readIndiaPostProxyConfig(env)
  return config ? indiaPostBot(config) : null
}

/** Who books new parcels. Null when nothing can: then staff book India Post by hand, as before. */
export const indiaPostBooker = (env: Env = process.env): IndiaPostBooker | null =>
  indiaPostBookerById("api", env) ?? indiaPostBookerById("bot", env)
