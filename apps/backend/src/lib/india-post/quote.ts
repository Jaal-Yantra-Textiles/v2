import {
  bookableOffices,
  IndiaPostApiError,
  IndiaPostClient,
  sizeProblems,
  type ArticleType,
  type FetchLike,
  type PostOffice,
} from "../../modules/shipping-providers/india-post/client"
import { mayUsePrice, readIndiaPostSettings, type IndiaPostSettings, type PriceUse } from "./settings"

/**
 * India Post's live price for one parcel within India, collected at the door.
 * The answer is one of three, and callers must keep them apart:
 *
 *   priced       this is what it costs
 *   not_offered  India Post can't take this parcel; the reason is for the reader
 *   unknown      we could not ask. Never a price, and never "not offered"
 */

export type ParcelToPrice = {
  /** Decides whose price may be shown: JYT's contract, or everybody's. */
  use: PriceUse
  fromPincode: string
  toPincode: string
  weightGrams: number
  box: { length: number; breadth: number; height: number }
}

export type IndiaPostQuote =
  | {
      state: "priced"
      /** Everything: tariff, tax and pickup. */
      pricePaise: number
      articleType: ArticleType
      chargedGrams: number | null
      /** The office that collects it. */
      officeId: string
    }
  | { state: "not_offered"; reason: string }
  | { state: "unknown"; reason: string }

/** A buyer or partner is waiting for the answer. */
const TIMEOUT_MS = 5_000
const PRICE_TTL_MS = 10 * 60_000
const OFFICE_TTL_MS = 24 * 60 * 60_000
/** After it could not be reached, don't make the next buyer wait for it too. */
const REST_MS = 30_000
const CACHE_MAX = 2_000

type Deps = { settings?: IndiaPostSettings | null; fetchImpl?: FetchLike; now?: () => number }

const cache = new Map<string, { until: number; value: unknown }>()
let restUntil = 0

/** Tests only. */
export const forgetIndiaPostQuotes = () => {
  cache.clear()
  restUntil = 0
}

async function cached<T>(key: string, ttl: number, now: number, read: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && hit.until > now) return hit.value as T
  const value = await read()
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!)
  cache.set(key, { until: now + ttl, value })
  return value
}

export const indiaPostClient = (
  settings: IndiaPostSettings,
  opts: { fetchImpl?: FetchLike; timeoutMs?: number } = {}
) =>
  new IndiaPostClient({
    baseUrl: `${settings.url}/api`,
    relayKey: settings.apiKey,
    fetchImpl: opts.fetchImpl,
    timeoutMs: opts.timeoutMs ?? 30_000,
  })

/** India Post itself said no to this parcel, as opposed to no answer at all. */
const isRefusal = (e: unknown): e is IndiaPostApiError =>
  e instanceof IndiaPostApiError &&
  (e.raw as any)?.relay !== true &&
  (e.status === null ? (e.raw as any)?.success === false : [400, 404, 422].includes(e.status))

const isPincode = (v: string) => /^[1-9]\d{5}$/.test(v)

/** The office that can collect from this pincode, or null when none does. */
async function pickupOffice(client: IndiaPostClient, pincode: string, now: number): Promise<PostOffice | null> {
  return cached(`office:${pincode}`, OFFICE_TTL_MS, now, async () => {
    try {
      return bookableOffices(await client.pincodeSearch(pincode))[0] ?? null
    } catch (e) {
      if (isRefusal(e)) return null
      throw e
    }
  })
}

export async function quoteIndiaPost(parcel: ParcelToPrice, deps: Deps = {}): Promise<IndiaPostQuote> {
  const settings = deps.settings === undefined ? readIndiaPostSettings() : deps.settings
  if (!settings) return { state: "unknown", reason: "India Post prices are not set up." }
  if (!mayUsePrice(settings, parcel.use)) return { state: "unknown", reason: "There is no public price to show." }
  const now = (deps.now ?? Date.now)()
  const from = parcel.fromPincode.trim()
  const to = parcel.toPincode.trim()
  if (!isPincode(from)) return { state: "not_offered", reason: "The place it leaves from has no valid pincode." }
  if (!isPincode(to)) return { state: "not_offered", reason: "The place it goes to has no valid Indian pincode." }
  // India Post charges by whole grams and centimetres, and rounds up.
  const weight = Math.ceil(parcel.weightGrams)
  const [length, breadth, height] = [parcel.box.length, parcel.box.breadth, parcel.box.height].map(Math.ceil)
  const type: ArticleType = settings.product === "BP" ? "BUSINESS_PARCEL" : "SP_INLAND_PARCEL"
  const size = sizeProblems(type, { weight_grams: weight, length_cm: length, breadth_cm: breadth, height_cm: height })
  if (size.length) return { state: "not_offered", reason: `India Post can't take this parcel. ${size.join(". ")}.` }
  if (restUntil > now) return { state: "unknown", reason: "India Post could not be asked for a price just now." }

  const client = indiaPostClient(settings, { fetchImpl: deps.fetchImpl, timeoutMs: TIMEOUT_MS })
  try {
    const [office, tariff] = await Promise.all([
      pickupOffice(client, from, now),
      cached(["price", settings.product, from, to, weight, length, breadth, height].join(":"), PRICE_TTL_MS, now, () =>
        client.tariff({
          product: settings.product,
          weight_grams: weight,
          source_pincode: from,
          destination_pincode: to,
          length_cm: length,
          width_cm: breadth,
          height_cm: height,
        })
      ),
    ])
    if (!office) return { state: "not_offered", reason: `India Post does not collect parcels from ${from}.` }
    const tariffPaise = Math.round(tariff.final_amount * 100)
    if (!(tariffPaise > 0)) return { state: "unknown", reason: "India Post gave no price for this parcel." }
    const free = settings.pickupFreeFromPaise !== null && tariffPaise >= settings.pickupFreeFromPaise
    return {
      state: "priced",
      pricePaise: tariffPaise + (free ? 0 : settings.pickupChargePaise),
      // Under 500 g it may be priced, and so must be booked, as a document.
      articleType: tariff.product_code === "SP_INLAND_DOC" ? "SP_INLAND_DOC" : type,
      chargedGrams: tariff.chargeable_weight_grams,
      officeId: office.office_id,
    }
  } catch (e: any) {
    if (isRefusal(e)) return { state: "not_offered", reason: `India Post can't take this parcel: ${e.message}` }
    if (!(e instanceof IndiaPostApiError) || e.status === null || e.status >= 500) restUntil = now + REST_MS
    return { state: "unknown", reason: "India Post could not be asked for a price just now." }
  }
}
