import type { ShipmentAddress } from "../../../modules/shipping-providers/provider-interface"

/**
 * Client for our India Post booking bot (repo `indiapost-automation`, live at
 * https://ip.jaalyantra.com). The bot drives the India Post customer portal in a
 * browser from Mumbai: it creates a domestic booking, adds it to the cart and
 * returns the article number (our AWB) and the booking reference.
 *
 * It does NOT pay, and nothing it does is final: it fills the booking, leaves
 * it in JYT's India Post cart and emails the founder the cart reference. A
 * person finishes it on India Post's site. It refuses, before the cart, a
 * booking that costs more than `maxTotal`.
 *
 * Async: `startIndiaPostBooking` queues a job, `getIndiaPostJob` reads it. A
 * run takes about 3.5 minutes and runs go one at a time, so a job may also
 * wait behind others.
 *
 * Every run touches JYT's real account. So: one attempt per parcel, never an
 * automatic retry, and an ambiguous outcome (timeout, cut connection) is
 * reported as "unknown" so a person checks the cart first.
 */

export type IndiaPostProxyConfig = { url: string; apiKey: string }

/** Emitted when a saved India Post booking should go to the booker. */
export const INDIA_POST_AUTO_BOOK_EVENT = "inventory_shipment.india_post_auto_book"

/** Both env vars set → the bot books India Post requests; otherwise staff do. */
export function readIndiaPostProxyConfig(
  env: Record<string, string | undefined> = process.env
): IndiaPostProxyConfig | null {
  const url = String(env.INDIA_POST_PROXY_URL ?? "").trim().replace(/\/+$/, "")
  const apiKey = String(env.INDIA_POST_PROXY_API_KEY ?? "").trim()
  return url && apiKey ? { url, apiKey } : null
}

export type IndiaPostAddress = {
  addressType: "H" | "O"
  firstName: string
  lastName: string
  mobile: string
  addressLine1: string
  addressLine2?: string
  pincode: number
}

export type IndiaPostBookingRequest = {
  sender: IndiaPostAddress
  recipient: IndiaPostAddress
  articles: Array<{
    weightGrams: number
    length: number
    breadth: number
    height: number
    shape: "Box Type"
  }>
  handover: { mode: "Doorstep Pickup"; pincode: number; pickupDate: string }
  /** The most this booking may cost, in rupees. The bot stops above it. */
  maxTotal: number
}

/** Why an address cannot go to the portal, or null when it can. */
export function indiaPostAddressProblem(a: Partial<ShipmentAddress> | undefined, who: string): string | null {
  if (!a) return `${who} address is missing`
  const missing: string[] = []
  if (!String(a.name || "").trim()) missing.push("name")
  if (indianMobile(a.phone).length !== 10) missing.push("10-digit mobile")
  if (!String(a.address_1 || "").trim()) missing.push("street address")
  if (!/^\d{6}$/.test(String(a.pincode || "").trim())) missing.push("6-digit pincode")
  return missing.length ? `${who} address is missing ${missing.join(", ")}` : null
}

/** Last 10 digits of a phone, so "+91 98111 22233" → "9811122233". */
export function indianMobile(phone: unknown): string {
  const digits = String(phone ?? "").replace(/\D/g, "")
  return digits.length >= 10 ? digits.slice(-10) : digits
}

/** The portal wants first + last name; a one-word business name fills both. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 1) {
    const only = parts[0] || "Warehouse"
    return { firstName: only, lastName: only }
  }
  return { firstName: parts[0], lastName: parts.slice(1).join(" ") }
}

const toPortalAddress = (a: ShipmentAddress): IndiaPostAddress => ({
  // Partners and our warehouses are businesses.
  addressType: "O",
  ...splitName(a.name),
  mobile: indianMobile(a.phone),
  addressLine1: String(a.address_1).trim(),
  ...(a.address_2 ? { addressLine2: String(a.address_2).trim() } : {}),
  pincode: Number(String(a.pincode).trim()),
})

/**
 * The bot's request body: one box on JYT's contract parcel service. City and
 * state are not sent; the portal derives them from the pincode and fails
 * loudly on a wrong one. Weight and box are never guessed.
 */
export function buildIndiaPostBookingRequest(input: {
  from: ShipmentAddress
  to: ShipmentAddress
  weightGrams: number
  box: { length: number; breadth: number; height: number }
  pickupDate: string
  maxTotal: number
}): IndiaPostBookingRequest {
  const sender = toPortalAddress(input.from)
  return {
    sender,
    recipient: toPortalAddress(input.to),
    articles: [
      {
        weightGrams: Math.ceil(input.weightGrams),
        length: Math.ceil(input.box.length),
        breadth: Math.ceil(input.box.breadth),
        height: Math.ceil(input.box.height),
        shape: "Box Type",
      },
    ],
    handover: { mode: "Doorstep Pickup", pincode: sender.pincode, pickupDate: input.pickupDate },
    maxTotal: input.maxTotal,
  }
}

export type IndiaPostBooking = {
  articleNumber: string
  bookingRef: string | null
  /** Rupees, or null when the bot did not report a price. */
  total: number | null
  chargedWeight: string | null
}

/**
 * `failed`  → the bot says it stopped before anything was added to the cart:
 *             safe for a person to book by hand.
 * `unknown` → we cannot tell (timeout, cut connection, failure after "add to
 *             cart"): a booking MAY exist. Check the portal's pending list first.
 */
export class IndiaPostProxyError extends Error {
  constructor(
    message: string,
    readonly outcome: "failed" | "unknown",
    readonly jobId: string | null = null
  ) {
    super(message)
    this.name = "IndiaPostProxyError"
  }
}

/** Was "add to cart" ever pressed? A press we only saw start may have worked. */
const reachedCart = (activities: any[] | undefined): boolean =>
  (activities || []).some((a) => /addToCart/i.test(String(a?.activity || "")))

/** Read the bot's job JSON into a booking, or throw IndiaPostProxyError. */
export function parseIndiaPostJob(job: any): IndiaPostBooking {
  const jobId = job?.id ? String(job.id) : null
  if (job?.status === "done") {
    // Only these fields are read. `result.after` is a large screenshot of the
    // account and must never be stored.
    const result = job.result || {}
    const ref = (result.refs || [])[0] || null
    const articleNumber = ref?.articleNumber || result.article?.barcode || null
    if (!articleNumber) {
      // Done, but no article number in the result: something IS in the cart.
      throw new IndiaPostProxyError("The bot finished but returned no article number", "unknown", jobId)
    }
    const total = Number(result.total ?? result.article?.total)
    return {
      articleNumber: String(articleNumber),
      bookingRef: ref?.bookingRef ? String(ref.bookingRef) : null,
      total: Number.isFinite(total) && total > 0 ? total : null,
      chargedWeight: result.article?.chargedWeight != null ? String(result.article.chargedWeight) : null,
    }
  }
  const reason = String(job?.error || `bot job ended '${job?.status ?? "unknown"}'`).slice(0, 500)
  throw new IndiaPostProxyError(reason, reachedCart(job?.activities) ? "unknown" : "failed", jobId)
}

export type IndiaPostJobTicket = { jobId: string; runId: string | null }

/**
 * Queue a booking and return straight away (`202 { jobId, runId }`). The
 * result is read later with `getIndiaPostJob`. Nothing here waits on the
 * portal, so no request of ours is held open while the bot works.
 */
export async function startIndiaPostBooking(
  config: IndiaPostProxyConfig,
  body: IndiaPostBookingRequest,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<IndiaPostJobTicket> {
  const fetchImpl = opts.fetchImpl ?? fetch
  let res: Response
  try {
    res = await fetchImpl(`${config.url}/bookings`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": config.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
    })
  } catch (e: any) {
    // The request may have reached the bot and been queued.
    throw new IndiaPostProxyError(
      `No answer from the India Post bot when queuing (${e?.name === "TimeoutError" ? "timed out" : e?.message || "network error"})`,
      "unknown"
    )
  }
  if (res.status === 401) throw new IndiaPostProxyError("The India Post bot refused our API key", "failed")
  const data: any = await res.json().catch(() => null)
  if (res.status === 202 && data?.jobId) {
    return { jobId: String(data.jobId), runId: data.runId ? String(data.runId) : null }
  }
  throw new IndiaPostProxyError(
    `The India Post bot did not queue the booking (HTTP ${res.status}${data?.error ? `: ${String(data.error).slice(0, 300)}` : ""})`,
    // A 4xx answer with an error body means nothing was queued.
    res.status >= 400 && res.status < 500 ? "failed" : "unknown"
  )
}

/**
 * The bot's job, or null when the bot does not know it. Throws only when the bot cannot be asked.
 */
export async function getIndiaPostJob(
  config: IndiaPostProxyConfig,
  jobId: string,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<any | null> {
  const fetchImpl = opts.fetchImpl ?? fetch
  const res = await fetchImpl(`${config.url}/jobs/${encodeURIComponent(jobId)}`, {
    headers: { "x-api-key": config.apiKey },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`India Post bot answered HTTP ${res.status} for job ${jobId}`)
  return res.json()
}
