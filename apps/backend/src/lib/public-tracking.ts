import { timingSafeEqual } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../modules/fullfilled_orders"
import type {
  TrackingEvent,
  TrackingResult,
} from "../modules/shipping-providers/provider-interface"
import {
  isSupportedCarrier,
} from "../modules/shipping-providers/resolver"
import { bookedOverLink, LINK_VIA } from "../modules/shipping-providers/cod-carrier"
import { REPORTED_NOT_CONFIRMED } from "../modules/shipping-providers/india-post/tracking"
import { PARTNER_ACCOUNT_REF, partnerAccountIdOf } from "../modules/shipping-providers/partner-shipping-account"
import { resolveShippingProviderForShipment } from "./partner-courier-account"
import { shipmentStatusFromTracking } from "../workflows/inventory_orders/lib/shipment-tracking"

/**
 * Our own public shipment-tracking page (GET /web/shipments/track/:awb).
 *
 * Carrier pages are not a link we can hand a customer: DTDC's sits behind a
 * CAPTCHA and its old URL 404s, India Post has no per-AWB link at all. So the
 * tracking link on a DTDC / India Post parcel points at our page, which reads
 * through this module.
 *
 * 🔴 The endpoint is unauthenticated: anyone holding (or guessing) an AWB can
 * call it. Everything returned is built field-by-field from an allowlist here —
 * never a spread of a carrier answer or a DB row. A carrier's `raw` payload
 * carries consignee names, phones and addresses; a shipment row carries order
 * ids and pickup locations. None of it may leave.
 */

/** The coarse lifecycle the page's stepper draws. */
export type PublicTrackingStatus =
  | "booked"
  | "picked_up"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "rto"
  | "cancelled"

export const PUBLIC_STATUS_LABELS: Record<PublicTrackingStatus, string> = {
  booked: "Booked",
  picked_up: "Picked up",
  in_transit: "In transit",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  rto: "Returning to sender",
  cancelled: "Cancelled",
}

export type PublicTrackingEvent = {
  /** ISO timestamp when the carrier's time could be parsed, else null. */
  time: string | null
  /** The carrier's own time text, kept only when `time` could not be parsed. */
  time_text: string | null
  status: string
  location: string | null
}

export type PublicTrackingResponse = {
  carrier: string
  carrier_name: string
  awb: string
  status: PublicTrackingStatus
  status_label: string
  /** The carrier's own wording of the current status, sanitized. */
  carrier_status: string | null
  estimated_delivery: string | null
  /** True when this came from the carrier just now (or a ≤10-min-old copy). */
  live: boolean
  /** When the carrier answer was fetched (live) — null for stored data. */
  checked_at: string | null
  events: PublicTrackingEvent[]
}

/** One response for every "no": unknown, malformed, or a lookup that threw. */
export const PUBLIC_TRACKING_NOT_FOUND = {
  message:
    "We couldn't find tracking for that number yet. Check the number, or try again once the courier has scanned the parcel.",
} as const

const AWB_RE = /^[A-Za-z0-9]{6,30}$/

/** Normalized AWB, or null when it is not a plausible waybill. */
export function normalizeAwb(input: unknown): string | null {
  const awb = String(input ?? "").trim()
  return AWB_RE.test(awb) ? awb : null
}

const CARRIER_NAMES: Record<string, string> = {
  dtdc: "DTDC",
  delhivery: "Delhivery",
  shiprocket: "Shiprocket",
  bluedart: "Blue Dart",
  shipglobal: "ShipGlobal",
  starfleet: "StarFleet",
  india_post: "India Post",
  "india post": "India Post",
  indiapost: "India Post",
  dhl: "DHL",
}

export function normalizeCarrier(carrier: unknown): string {
  return String(carrier ?? "").trim().toLowerCase()
}

export function carrierDisplayName(carrier: unknown): string {
  const c = normalizeCarrier(carrier)
  if (!c) return "Courier"
  if (CARRIER_NAMES[c]) return CARRIER_NAMES[c]
  // Free-text carrier an operator typed on an external attach: title-case it,
  // but never echo something long enough to be a note rather than a name.
  return c
    .slice(0, 40)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase())
}

/**
 * Scrub a carrier-supplied string before it goes on a public page.
 *
 * Carrier scan text is free text, and some carriers put the receiver in it
 * ("Delivered to ARUN KUMAR (self) 98xxxxxx12"). We keep the event, drop
 * anything after "to"/"by" on a delivery line, and redact emails and long
 * digit runs (phones). Pincodes (6 digits) survive — they are hub-level.
 */
export function sanitizePublicText(input: unknown, max = 140): string {
  let s = String(input ?? "")
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u001f\u007f]+/g, " ")
  s = s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "")
  s = s.replace(/\+?\d[\d\s-]{6,}\d/g, (m) =>
    m.replace(/\D/g, "").length >= 8 ? "" : m
  )
  s = s.replace(
    /\b(delivered|handed over|received)\s+(to|by)\b.*$/i,
    (_m, verb: string) => verb
  )
  s = s.replace(/\b(receiver|consignee|recipient|received by|contact|mobile|phone|ph)\s*[:\-].*$/i, "")
  s = s.replace(/\s+/g, " ").trim()
  s = s.replace(/[\s,;:(\-]+$/, "")
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}

const IST_OFFSET = "+05:30"

/**
 * Carrier time → ISO. Carriers disagree on format (ISO, "YYYY-MM-DD HH:mm:ss",
 * DTDC's "DDMMYYYY HHMM", "DD-MM-YYYY HH:mm"); naive times are Indian carriers'
 * local time, so read them as IST rather than the server's zone.
 */
export function parseCarrierTime(input: unknown): string | null {
  const raw = String(input ?? "").trim()
  if (!raw) return null

  const toIso = (y: string, mo: string, d: string, h = "00", mi = "00", s = "00") => {
    const iso = `${y}-${mo}-${d}T${h.padStart(2, "0")}:${mi}:${s}${IST_OFFSET}`
    const t = Date.parse(iso)
    return Number.isFinite(t) ? new Date(t).toISOString() : null
  }

  // DD-MM-YYYY / DD/MM/YYYY [HH:mm[:ss]]
  let m = raw.match(/^(\d{2})[-/.](\d{2})[-/.](\d{4})(?:[ T]+(\d{1,2}):?(\d{2})(?::?(\d{2}))?)?/)
  if (m) return toIso(m[3], m[2], m[1], m[4], m[5], m[6])

  // DDMMYYYY [HHMM] (DTDC)
  m = raw.match(/^(\d{2})(\d{2})(\d{4})(?:\s+(\d{2}):?(\d{2}))?$/)
  if (m) return toIso(m[3], m[2], m[1], m[4], m[5])

  // YYYY-MM-DD[ T]HH:mm[:ss] with no zone → IST
  m = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/)
  if (m) return toIso(m[1], m[2], m[3], m[4], m[5], m[6])

  const t = Date.parse(raw)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** Our stored shipment status (either source) → the public lifecycle. */
export function publicStatusFromStored(status: unknown): PublicTrackingStatus {
  switch (String(status || "").toLowerCase()) {
    case "picked_up":
      return "picked_up"
    case "in_transit":
      return "in_transit"
    case "out_for_delivery":
      return "out_for_delivery"
    case "delivered":
      return "delivered"
    case "rto":
      return "rto"
    case "cancelled":
    case "canceled":
      return "cancelled"
    default:
      return "booked"
  }
}

const SCAN_TYPE_STATUS: Record<string, PublicTrackingStatus> = {
  created: "booked",
  manifested: "booked",
  pickup_scheduled: "booked",
  picked_up: "picked_up",
  shipped: "in_transit",
  in_transit: "in_transit",
  out_for_delivery: "out_for_delivery",
  delivered: "delivered",
  rto: "rto",
  cancelled: "cancelled",
}

/**
 * A live carrier answer → public status. The shared tracking-sync mapping
 * reads the carrier's headline status first; when it can't place it (pre-pickup
 * noise, an unfamiliar label), the newest event's coarse scan type decides; and
 * when neither does, our stored status stands.
 */
export function publicStatusFromTracking(
  tracking: Pick<TrackingResult, "current_status" | "current_status_code" | "events">,
  fallback: PublicTrackingStatus
): PublicTrackingStatus {
  const mapped = shipmentStatusFromTracking(tracking)
  if (mapped) return publicStatusFromStored(mapped)
  const newest = newestEvent(tracking.events || [])
  if (!newest) return fallback
  // The newest event's own wording first: the DTDC plugin tags every
  // "Pickup Awaited / Rescheduled" and "Not Picked" event as `picked_up`, so
  // trusting its scan_type showed "Picked up" for a parcel never collected.
  const byText = shipmentStatusFromTracking({
    current_status: newest.status || "",
    current_status_code: undefined,
  })
  if (byText) return publicStatusFromStored(byText)
  const byScan = SCAN_TYPE_STATUS[String(newest.scan_type || "").toLowerCase()]
  return byScan || fallback
}

function newestEvent(events: TrackingEvent[]): TrackingEvent | undefined {
  let best: TrackingEvent | undefined
  let bestT = -Infinity
  for (const e of events) {
    const iso = parseCarrierTime(e?.timestamp)
    const t = iso ? Date.parse(iso) : -Infinity
    if (!best || t > bestT) {
      best = e
      bestT = t
    }
  }
  return best
}

const MAX_EVENTS = 60

/** Carrier events → public timeline, newest first, scrubbed. */
export function sanitizeTrackingEvents(events: unknown): PublicTrackingEvent[] {
  if (!Array.isArray(events)) return []
  const out: PublicTrackingEvent[] = []
  for (const e of events) {
    if (!e || typeof e !== "object") continue
    const status = sanitizePublicText((e as any).status)
    if (!status) continue
    const time = parseCarrierTime((e as any).timestamp)
    const location = sanitizePublicText((e as any).location, 60) || null
    out.push({
      time,
      time_text: time ? null : sanitizePublicText((e as any).timestamp, 40) || null,
      status,
      location,
    })
  }
  out.sort((a, b) => {
    const ta = a.time ? Date.parse(a.time) : -Infinity
    const tb = b.time ? Date.parse(b.time) : -Infinity
    return tb - ta
  })
  return out.slice(0, MAX_EVENTS)
}

/** What we know about a parcel from our own rows — never sent as-is. */
export type StoredShipment = {
  source: "inventory_shipment" | "fulfillment"
  carrier: string
  status: PublicTrackingStatus
  /** Our recorded scans (`metadata|data.tracking_events`), for the offline view. */
  events: PublicTrackingEvent[]
  /** Whose courier account it was booked on. Used for the lookup, never shown. */
  account_ref?: Record<string, string | null>
}

/**
 * A delivery India Post reported that its own tracking has not confirmed yet.
 * Staff and partners see that line; a buyer never does, so they are not told
 * "delivered" (or shown our internal wording) before it is true.
 */
function isUnconfirmedRecord(r: any): boolean {
  if (r?.unconfirmed === true) return true
  return [r?.status, r?.scan].some((t) =>
    String(t ?? "").toLowerCase().includes(REPORTED_NOT_CONFIRMED.toLowerCase())
  )
}

/**
 * `tracking_events` our sync workflows append (status + when we heard it),
 * without any line still waiting on the courier's confirmation.
 */
export function storedEventsToPublic(records: unknown): PublicTrackingEvent[] {
  if (!Array.isArray(records)) return []
  return sanitizeTrackingEvents(
    records.filter((r: any) => !isUnconfirmedRecord(r)).map((r: any) => ({
      timestamp: r?.at || r?.received_at,
      status: r?.status,
      location: "",
    }))
  )
}

/** Build the public answer. Every field is chosen here; nothing is spread. */
export function buildPublicTrackingResponse(args: {
  awb: string
  stored: StoredShipment
  live?: { tracking: Pick<TrackingResult, "current_status" | "current_status_code" | "estimated_delivery" | "events">; checked_at: string } | null
}): PublicTrackingResponse {
  const { awb, stored, live } = args
  if (live) {
    // A cancelled or delivered row is final on our side; a carrier that
    // still reports the old waybill must not resurrect it.
    const status =
      stored.status === "cancelled" || stored.status === "delivered"
        ? stored.status
        : publicStatusFromTracking(live.tracking, stored.status)
    return {
      carrier: stored.carrier,
      carrier_name: carrierDisplayName(stored.carrier),
      awb,
      status,
      status_label: PUBLIC_STATUS_LABELS[status],
      carrier_status: sanitizePublicText(live.tracking.current_status, 80) || null,
      estimated_delivery:
        parseCarrierTime(live.tracking.estimated_delivery) ??
        (sanitizePublicText(live.tracking.estimated_delivery, 40) || null),
      live: true,
      checked_at: live.checked_at,
      events: sanitizeTrackingEvents(live.tracking.events),
    }
  }
  return {
    carrier: stored.carrier,
    carrier_name: carrierDisplayName(stored.carrier),
    awb,
    status: stored.status,
    status_label: PUBLIC_STATUS_LABELS[stored.status],
    carrier_status: null,
    estimated_delivery: null,
    live: false,
    checked_at: null,
    events: stored.events,
  }
}

/**
 * AWB → our shipment. Inventory-order shipments first (the column is
 * indexed and exact), then customer-order fulfillments via the label
 * tracking number — the only queryable AWB on a fulfillment (`data` is jsonb).
 */
export async function findStoredShipment(
  container: MedusaContainer,
  awb: string
): Promise<StoredShipment | null> {
  const fulfilledOrders: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const rows = await fulfilledOrders.listInventoryShipments({ awb })
  const list = (Array.isArray(rows) ? rows : [rows]).filter(
    (r: any) => r && String(r.awb || "").trim() === awb
  )
  if (list.length) {
    // A re-booked parcel can leave a cancelled row on the same AWB; prefer
    // the live one.
    const row = list.find((r: any) => r.status !== "cancelled") || list[0]
    return {
      source: "inventory_shipment",
      carrier: normalizeCarrier(row.carrier),
      status: publicStatusFromStored(row.status),
      events: storedEventsToPublic(row.metadata?.tracking_events),
    }
  }

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: fulfillments } = await query.graph({
    entity: "fulfillment",
    fields: [
      "id",
      "data",
      "provider_id",
      "shipped_at",
      "delivered_at",
      "canceled_at",
      "labels.tracking_number",
    ],
    filters: { labels: { tracking_number: awb } },
  })
  const matches = (fulfillments || []).filter((f: any) =>
    (f?.labels || []).some((l: any) => String(l?.tracking_number || "").trim() === awb)
  )
  if (!matches.length) return null
  const f = matches.find((x: any) => !x.canceled_at) || matches[0]
  const data = (f.data || {}) as Record<string, any>
  const status: PublicTrackingStatus = f.canceled_at
    ? "cancelled"
    : f.delivered_at
      ? "delivered"
      : f.shipped_at
        ? "picked_up"
        : "booked"
  return {
    source: "fulfillment",
    carrier: normalizeCarrier(data.carrier || carrierFromProviderId(f.provider_id)),
    status,
    events: storedEventsToPublic(data.tracking_events),
    account_ref: {
      [PARTNER_ACCOUNT_REF]: partnerAccountIdOf(data),
      via: bookedOverLink(data) ? LINK_VIA : null,
    },
  }
}

/** `shiprocket_shiprocket` / `delhivery` → carrier id, when it is one we know. */
function carrierFromProviderId(providerId: unknown): string {
  const head = String(providerId || "").split("_")[0].toLowerCase()
  return isSupportedCarrier(head) ? head : ""
}

const LIVE_TTL_SECONDS = 600
const FAILURE_TTL_SECONDS = 60

type CachedLive =
  | { ok: true; tracking: Pick<TrackingResult, "current_status" | "current_status_code" | "estimated_delivery" | "events">; checked_at: string }
  | { ok: false }

/**
 * Fallback cache for when the Caching module can't be resolved. Small, TTL'd,
 * and bounded: insertion order doubles as LRU order (re-set on hit).
 */
class TtlLru<V> {
  private map = new Map<string, { v: V; exp: number }>()
  constructor(private max = 500) {}
  get(key: string): V | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (hit.exp < Date.now()) {
      this.map.delete(key)
      return undefined
    }
    this.map.delete(key)
    this.map.set(key, hit)
    return hit.v
  }
  set(key: string, v: V, ttlSeconds: number) {
    this.map.delete(key)
    this.map.set(key, { v, exp: Date.now() + ttlSeconds * 1000 })
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }
}

const memoryCache = new TtlLru<CachedLive>()
const inFlight = new Map<string, Promise<CachedLive>>()

function resolveCache(container: MedusaContainer): any | null {
  try {
    return container.resolve(Modules.CACHING)
  } catch {
    return null
  }
}

/**
 * The carrier's live answer, reduced to what the page may show and cached
 * ~10 min per AWB so a customer refreshing the page doesn't become a carrier
 * API call each time. A failure is cached for a minute for the same reason.
 *
 * 🔑 The CACHING module's API is an options object (`get({key})`,
 * `set({key,data,ttl})`), not the old positional Cache module — see
 * lib/shipping-estimate.ts.
 */
export async function fetchLiveTracking(
  container: MedusaContainer,
  carrier: string,
  awb: string,
  /** The booking's stored data: says whose courier account it is on. */
  data?: Record<string, any> | null
): Promise<CachedLive> {
  if (!isSupportedCarrier(carrier)) return { ok: false }

  const key = `public-track:v1:${carrier}:${awb}`
  const cache = resolveCache(container)

  const cached: CachedLive | undefined = cache
    ? ((await cache.get({ key }).catch(() => null)) as CachedLive | null) ?? undefined
    : memoryCache.get(key)
  if (cached) return cached

  const pending = inFlight.get(key)
  if (pending) return pending

  const work = (async (): Promise<CachedLive> => {
    let result: CachedLive
    try {
      const provider = await resolveShippingProviderForShipment(container, carrier, data)
      if (typeof provider?.track !== "function") {
        result = { ok: false }
      } else {
        const t = await provider.track({ awb })
        // Keep ONLY the fields the page can use — `raw`, origin/destination
        // and anything else a carrier adds never reaches the cache either.
        result = {
          ok: true,
          checked_at: new Date().toISOString(),
          tracking: {
            current_status: String(t?.current_status ?? ""),
            current_status_code: t?.current_status_code,
            estimated_delivery: t?.estimated_delivery ?? null,
            events: (Array.isArray(t?.events) ? t.events : []).map((e) => ({
              timestamp: String(e?.timestamp ?? ""),
              status: String(e?.status ?? ""),
              location: String(e?.location ?? ""),
              scan_type: String(e?.scan_type ?? ""),
            })),
          },
        }
      }
    } catch (e: any) {
      try {
        const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
        logger?.warn?.(`[public-track] live ${carrier} track failed for ${awb}: ${e?.message || e}`)
      } catch {
        /* no logger */
      }
      result = { ok: false }
    }
    const ttl = result.ok ? LIVE_TTL_SECONDS : FAILURE_TTL_SECONDS
    if (cache) {
      await cache.set({ key, data: result, ttl }).catch(() => {})
    } else {
      memoryCache.set(key, result, ttl)
    }
    return result
  })()

  inFlight.set(key, work)
  try {
    return await work
  } finally {
    inFlight.delete(key)
  }
}

/**
 * The whole lookup: stored row → (cached) live carrier answer → public view.
 * Returns null for "nothing to show", which the route turns into the one
 * generic 404 — including when the lookup itself throws.
 */
export async function getPublicTracking(
  container: MedusaContainer,
  rawAwb: unknown
): Promise<PublicTrackingResponse | null> {
  let awb = normalizeAwb(rawAwb)
  if (!awb) return null

  // Waybills are stored as the carrier issued them (almost always upper case);
  // a customer typing one in lower case should still find it.
  let stored = await findStoredShipment(container, awb)
  if (!stored && awb.toUpperCase() !== awb) {
    awb = awb.toUpperCase()
    stored = await findStoredShipment(container, awb)
  }
  if (!stored) return null

  // A cancelled waybill is final; asking the carrier about it is a wasted call.
  const live =
    stored.status === "cancelled" ? ({ ok: false } as CachedLive) : await fetchLiveTracking(container, stored.carrier, awb, stored.account_ref)

  return buildPublicTrackingResponse({
    awb,
    stored,
    live: live.ok ? { tracking: live.tracking, checked_at: live.checked_at } : null,
  })
}

/**
 * When `PUBLIC_TRACKING_KEY` is set, only our storefront (which checks
 * Cloudflare Turnstile before it asks) may read tracking: a caller without the
 * key gets the same 404 as an unknown AWB. Unset = open, as before.
 */
export function trackingKeyAccepted(expected: string | undefined, given: unknown): boolean {
  const want = (expected || "").trim()
  if (!want) return true
  const got = Buffer.from(String((Array.isArray(given) ? given[0] : given) || ""))
  const exp = Buffer.from(want)
  return got.length === exp.length && timingSafeEqual(got, exp)
}
