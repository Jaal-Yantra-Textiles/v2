import type { ArticleType, TariffProduct } from "../../modules/shipping-providers/india-post/client"
import { parseBarcodeRange, type BarcodeRange } from "../../modules/shipping-providers/india-post/barcode"

/**
 * How we reach India Post's production API, from the environment.
 *
 *   INDIA_POST_API_URL, INDIA_POST_API_KEY   our relay in India: prices and tracking
 *   INDIA_POST_CUSTOMER_ID                   our customer id
 *   INDIA_POST_CONTRACTS                     one contract per article type:
 *                                            "SP_INLAND_PARCEL=123,BUSINESS_PARCEL=456"
 *   INDIA_POST_PRODUCT                       "SP" (Speed Post, the default) or "BP"
 *   INDIA_POST_TARIFF_SOURCE                 what the price calculator answers our login
 *                                            with: "contract" or "public". Leave it out
 *                                            until India Post has told us
 *   INDIA_POST_B2B_PRICE                     which of the two B2B parcels use (default contract)
 *   INDIA_POST_STORE_PRICE                   and store checkouts (default public)
 *   INDIA_POST_PICKUP_CHARGE                 rupees added for the doorstep pickup
 *   INDIA_POST_PICKUP_FREE_FROM              no pickup charge from this price up
 *   INDIA_POST_API_BOOKING=1                 book by API; also needs the ids above and
 *   INDIA_POST_NUMBER_RANGE                  our tracking numbers, "ET21433001XIN-ET21434000XIN"
 */
export type PriceSource = "contract" | "public"
/** `b2b`: supplier orders and goods between makers. `store`: a shopper's order. */
export type PriceUse = "b2b" | "store"

export type IndiaPostSettings = {
  url: string
  apiKey: string
  product: Extract<TariffProduct, "SP" | "BP">
  tariffSource: PriceSource | null
  priceFor: Record<PriceUse, PriceSource>
  pickupChargePaise: number
  pickupFreeFromPaise: number | null
  /** Set only when bookings may go through the API. */
  booking: { customerId: string; contracts: Partial<Record<ArticleType, string>>; range: BarcodeRange } | null
}

type Env = Record<string, string | undefined>

const paise = (v: string | undefined): number | null => {
  const n = Number(String(v ?? "").trim() || NaN)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null
}

export function readContracts(raw: string | undefined): Partial<Record<ArticleType, string>> {
  return Object.fromEntries(
    String(raw ?? "")
      .split(",")
      .map((pair) => pair.split("=").map((s) => s.trim()))
      .filter(([type, id]) => type && /^\d+$/.test(id ?? ""))
  )
}

function readRange(raw: string | undefined): BarcodeRange | null {
  const [from, to] = String(raw ?? "").split("-")
  try {
    return parseBarcodeRange(from, to ?? "")
  } catch {
    return null
  }
}

const source = (v: string | undefined): PriceSource | null => (v === "contract" || v === "public" ? v : null)

/**
 * May this price be used here? A shopper must never see or pay JYT's contract
 * price (founder, 2026-12-29), so a store needs a price KNOWN to be public. For
 * B2B a public price is fine too: it is what JYT would pay without a contract.
 */
export const mayUsePrice = (s: Pick<IndiaPostSettings, "tariffSource" | "priceFor">, use: PriceUse): boolean =>
  s.priceFor[use] === "public" ? s.tariffSource === "public" : use === "b2b"

/** Null when the relay is not set up: then there are no live prices and no tracking. */
export function readIndiaPostSettings(env: Env = process.env): IndiaPostSettings | null {
  const url = String(env.INDIA_POST_API_URL ?? "")
    .trim()
    .replace(/\/+$/, "")
  const apiKey = String(env.INDIA_POST_API_KEY ?? "").trim()
  if (!url || !apiKey) return null
  const contracts = readContracts(env.INDIA_POST_CONTRACTS)
  const customerId = String(env.INDIA_POST_CUSTOMER_ID ?? "").trim()
  const range = readRange(env.INDIA_POST_NUMBER_RANGE)
  const booking =
    env.INDIA_POST_API_BOOKING === "1" && customerId && range && Object.keys(contracts).length
      ? { customerId, contracts, range }
      : null
  return {
    url,
    apiKey,
    // The bot can only book Speed Post, and every product has a contract of its own.
    product: env.INDIA_POST_PRODUCT === "BP" && booking && contracts.BUSINESS_PARCEL ? "BP" : "SP",
    tariffSource: source(env.INDIA_POST_TARIFF_SOURCE),
    priceFor: { b2b: source(env.INDIA_POST_B2B_PRICE) ?? "contract", store: source(env.INDIA_POST_STORE_PRICE) ?? "public" },
    pickupChargePaise: paise(env.INDIA_POST_PICKUP_CHARGE) ?? 0,
    pickupFreeFromPaise: paise(env.INDIA_POST_PICKUP_FREE_FROM),
    booking,
  }
}
