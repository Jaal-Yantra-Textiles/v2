/**
 * #3027 — tracking for a waybill on the DTDC B2B account.
 *
 * CONFIRMED LIVE 2026-12-23: the tracking login the retail account uses
 * (`blktracksvc`, `DTDC_TRACKING_*`) answers "Not Authorized" for a B2B
 * waybill. The booking service's own track call does answer:
 *
 *   GET {booking host}/api/customer/integration/consignment/track?reference_number=<awb>
 *   header `api-key`: the B2B key
 *
 * The reply carries a `status` and `events[]`, each event with a `type` and an
 * `event_time` in milliseconds. Only those four names were recorded, so where
 * the block sits (top level or under `data`) and where an event's place is
 * named are read defensively.
 *
 * 🔴 Conservative on purpose. Only event types seen on a real parcel are
 * given a meaning here (five on 2026-12-23; five more on D1027739451, picked
 * up 2026-12-26). Any other type moves NOTHING: a guess from an unfamiliar
 * word could mark a parcel delivered that is not. On the timeline it shows
 * DTDC's own words (`customer_update`) when the shared status mapping cannot
 * read them, else "Update not recognised". Add a type to
 * `DTDC_B2B_EVENT_STATUS` once it has been seen on a real parcel.
 */
import { MedusaError } from "@medusajs/framework/utils"

import { shipmentStatusFromTracking } from "../../workflows/inventory_orders/lib/shipment-tracking"
import type { ShipmentRef, TrackingEvent, TrackingResult } from "./provider-interface"

type FetchLike = (input: string, init?: Record<string, any>) => Promise<any>

const LIVE_BOOKING_BASE = "https://pxapi.dtdc.in"
/** ASSUMED: the track call was only ever made on the live host. */
const SANDBOX_BOOKING_BASE = "https://alphademodashboardapi.shipsy.io"
export const DTDC_B2B_TRACK_PATH = "/api/customer/integration/consignment/track"

export type DtdcB2bEventMeaning = {
  /**
   * The words shown, and what the shared status mapping
   * (`shipmentStatusFromTracking`) reads. Chosen so that mapping lands on
   * `moves_to` and nothing further.
   */
  label: string
  /** Coarse class for the timeline. */
  scan_type: string
  /** The shipment status this may move the row to; null = no change. */
  moves_to: "pickup_scheduled" | "picked_up" | "in_transit" | "cancelled" | null
}

/** Every event type seen live (2026-12-23 and 2026-12-26), and nothing else. */
export const DTDC_B2B_EVENT_STATUS: Readonly<Record<string, DtdcB2bEventMeaning>> = {
  // The booking itself. The row is already "created".
  softdata_upload: { label: "Booked", scan_type: "created", moves_to: null },
  pickup_scheduled: { label: "Pickup Scheduled", scan_type: "pickup_scheduled", moves_to: "pickup_scheduled" },
  // The courier reached the sender. Not proof the parcel was handed over.
  pickup_arrival: { label: "Courier Arrived For Pickup", scan_type: "pickup_scheduled", moves_to: "pickup_scheduled" },
  // Still at the sender.
  not_picked_up: { label: "Not Picked Up", scan_type: "pickup_scheduled", moves_to: "pickup_scheduled" },
  cancelled: { label: "Cancelled", scan_type: "cancelled", moves_to: "cancelled" },
  // Seen on D1027739451 (2026-12-25/26). The three before pickup still wait at
  // the sender; each label carries "Pickup" so the shared mapping reads it so.
  pickup_awaited: { label: "Pickup Awaited", scan_type: "pickup_scheduled", moves_to: "pickup_scheduled" },
  assigned_to_hub: { label: "Pickup Assigned To Hub", scan_type: "pickup_scheduled", moves_to: "pickup_scheduled" },
  pickup_accepted: { label: "Pickup Accepted By Courier", scan_type: "pickup_scheduled", moves_to: "pickup_scheduled" },
  // Handed over (DTDC records a signature). "Picked Up", never "Pickup
  // Completed": the shared mapping reads any "Pickup" as still waiting.
  pickup_completed: { label: "Picked Up", scan_type: "picked_up", moves_to: "picked_up" },
  // Booked in at DTDC's origin branch after pickup.
  booked_at_hub: { label: "In Transit (At Origin Branch)", scan_type: "in_transit", moves_to: "in_transit" },
}

/** Shown for a type with no entry above. Deliberately says nothing a status mapping could read. */
export const DTDC_B2B_UNRECOGNISED_LABEL = "Update not recognised"
const UNRECOGNISED: DtdcB2bEventMeaning = {
  label: DTDC_B2B_UNRECOGNISED_LABEL,
  scan_type: "unknown",
  moves_to: null,
}

const typeKey = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")

/** PURE. What one DTDC B2B event type means to us; unknown types mean no change. */
export function dtdcB2bEventMeaning(type: unknown): DtdcB2bEventMeaning {
  const key = typeKey(type)
  return Object.prototype.hasOwnProperty.call(DTDC_B2B_EVENT_STATUS, key)
    ? DTDC_B2B_EVENT_STATUS[key]
    : UNRECOGNISED
}

/**
 * PURE. What the timeline shows for an event type we do not know: DTDC's own
 * words when the shared mapping cannot read them as any status, else the bare
 * "Update not recognised". The words never move a shipment: a "Delivered" or
 * "In Transit" from an unknown type falls back to the bare label.
 */
export function dtdcB2bUnrecognisedLabel(customerUpdate: unknown): string {
  const words = String(customerUpdate ?? "").replace(/\s+/g, " ").trim().slice(0, 80)
  if (!words) return DTDC_B2B_UNRECOGNISED_LABEL
  const label = `DTDC: ${words}`
  return shipmentStatusFromTracking({ current_status: label }) === null ? label : DTDC_B2B_UNRECOGNISED_LABEL
}

/** PURE. `event_time` (milliseconds, as a number or digits) as ISO; an ISO string is kept; else "". */
export function dtdcB2bEventTime(value: unknown): { iso: string; ms: number } {
  const n = typeof value === "number" ? value : /^\d{10,}$/.test(String(value ?? "").trim()) ? Number(value) : NaN
  if (Number.isFinite(n) && n > 0) {
    // Ten digits would be seconds; the live value was milliseconds.
    const ms = n < 1e11 ? n * 1000 : n
    return { iso: new Date(ms).toISOString(), ms }
  }
  const parsed = Date.parse(String(value ?? ""))
  return Number.isFinite(parsed) ? { iso: new Date(parsed).toISOString(), ms: parsed } : { iso: "", ms: -Infinity }
}

/** The block that holds `status` / `events`, wherever the reply puts it. */
const trackBlock = (body: any): any => {
  const candidates = [body, body?.data, Array.isArray(body?.data) ? body.data[0] : undefined]
  return (
    candidates.find((c) => c && typeof c === "object" && Array.isArray(c.events)) ??
    candidates.find((c) => c && typeof c === "object" && !Array.isArray(c) && typeof c.status === "string") ??
    {}
  )
}

/**
 * PURE. The track reply in the shared tracking shape.
 *
 * The headline status is the NEWEST event's meaning; with no events, the
 * reply's own `status` when it is one of the known types. Anything else reads
 * "Unknown" (no events) or, for an unfamiliar newest event, DTDC's words or
 * "Update not recognised": all leave the shipment where it is.
 */
export function normalizeDtdcB2bTracking(body: any, awb: string): TrackingResult {
  const block = trackBlock(body)
  const rows: any[] = Array.isArray(block.events) ? block.events.filter((e: any) => e && typeof e === "object") : []
  const read = rows.map((e) => {
    const meaning = dtdcB2bEventMeaning(e.type)
    const time = dtdcB2bEventTime(e.event_time)
    const event: TrackingEvent = {
      timestamp: time.iso,
      status: meaning === UNRECOGNISED ? dtdcB2bUnrecognisedLabel(e.customer_update) : meaning.label,
      location: String(e.location ?? e.hub_name ?? e.city ?? ""),
      scan_type: meaning.scan_type,
    }
    return { event, ms: time.ms }
  })
  // Newest first, like every other carrier's list.
  read.sort((a, b) => (a.ms === b.ms ? 0 : b.ms > a.ms ? 1 : -1))

  const headline = read.length
    ? read[0].event.status
    : dtdcB2bEventMeaning(block.status) !== UNRECOGNISED
      ? dtdcB2bEventMeaning(block.status).label
      : "Unknown"

  return {
    carrier: "dtdc",
    awb: String(block.reference_number ?? awb),
    current_status: headline,
    estimated_delivery: null,
    events: read.map((r) => r.event),
    raw: body,
  }
}

/** DTDC's own words for a refused track call, wherever they sit. */
const refusalWords = (body: any): string => {
  const said = [body?.error?.message, body?.message, body?.error, body?.reason, body?.raw]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .find(Boolean)
  return said || ""
}

export type DtdcB2bTrackOptions = {
  /** The B2B key. Never the retail one. */
  api_key: string
  sandbox?: boolean
  /** Deterministic transport for tests and local runs (`DTDC_B2B_STUB=1`). */
  fetchImpl?: FetchLike
}

/**
 * Ask the booking service where a B2B waybill is. Read-only: it books,
 * cancels and schedules nothing.
 */
export async function trackDtdcB2b(ref: ShipmentRef, opts: DtdcB2bTrackOptions): Promise<TrackingResult> {
  const awb = String(ref.awb || ref.provider_refs?.awb || "").trim()
  if (!awb) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "DTDC B2B tracking needs an AWB number.")
  }
  const send: FetchLike = opts.fetchImpl ?? ((input, init) => fetch(input, init as any))
  const base = opts.sandbox ? SANDBOX_BOOKING_BASE : LIVE_BOOKING_BASE
  const res = await send(`${base}${DTDC_B2B_TRACK_PATH}?reference_number=${encodeURIComponent(awb)}`, {
    method: "GET",
    headers: { "api-key": opts.api_key, Accept: "application/json" },
  })
  const text = await res.text().catch(() => "")
  let body: any
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    body = { raw: text }
  }
  const refused =
    !res.ok || body?.success === false || /^(error|fail(ed|ure)?)$/i.test(String(body?.status ?? "").trim())
  if (refused) {
    const said = refusalWords(body)
    const unauthorised = res.status === 401 || res.status === 403 || /not\s+authori[sz]ed|unauthori[sz]ed/i.test(said)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      unauthorised
        ? `DTDC B2B would not track ${awb}: not authorised. The waybill is most likely not on the B2B account, or DTDC_B2B_API_KEY is not that account's key.` +
            (said ? ` (DTDC said: ${said})` : "")
        : `DTDC B2B tracking failed for ${awb}: ${said || `HTTP ${res.status}`}`
    )
  }
  return normalizeDtdcB2bTracking(body, awb)
}
