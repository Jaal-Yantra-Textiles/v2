import { MedusaError } from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"

import { quoteIndiaPost, type IndiaPostQuote } from "../india-post/quote"
import type { ParcelEnds } from "./book"
import { PARCEL_LIMIT_PAISE, readParcel, type Box } from "./rules"

/** India Post's live price for a parcel someone is about to send. */

type Parcel = { weightGrams: number; box: Box }

/** Addresses that cannot be read give no price; the booking itself checks them again. */
export async function priceParcel(ends: Promise<ParcelEnds>, parcel: Parcel): Promise<IndiaPostQuote> {
  const read = await ends.catch(() => null)
  if (!read) return { state: "unknown", reason: "The parcel's addresses could not be read." }
  return quoteIndiaPost({ fromPincode: read.from?.pincode ?? "", toPincode: read.to?.pincode ?? "", ...parcel, use: "b2b" })
}

/** Refuse a parcel India Post can't take, before anything is saved. Null = no price known. */
export function offeredPricePaise(quote: IndiaPostQuote): number | null {
  if (quote.state === "not_offered") throw new MedusaError(MedusaError.Types.INVALID_DATA, quote.reason)
  return quote.state === "priced" ? quote.pricePaise : null
}

/** What a form shows. `by_hand`: over the limit, so JYT's team books it. */
export const priceView = (quote: IndiaPostQuote) =>
  quote.state === "priced"
    ? {
        state: quote.state,
        price: quote.pricePaise / 100,
        by_hand: quote.pricePaise > PARCEL_LIMIT_PAISE,
        reason: null,
      }
    : { state: quote.state, price: null, by_hand: false, reason: quote.reason }

const size = z.coerce.number().positive()
const PriceQuery = z.object({
  weight_grams: size,
  length: size,
  breadth: size,
  height: size,
  /** Where it leaves from, when it isn't the usual place. */
  from_location_id: z.string().optional(),
  to_location_id: z.string().optional(),
})

/** The parcel in a price request's query string. */
export function readPriceQuery(query: unknown): Parcel & { fromLocationId?: string; toLocationId?: string } {
  const q = PriceQuery.safeParse(query)
  if (!q.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Give the parcel's weight_grams, length, breadth and height.")
  }
  const { weight_grams, length, breadth, height, from_location_id, to_location_id } = q.data as Record<string, any>
  return {
    ...readParcel({ weightGrams: weight_grams, dimensionsCm: { length, breadth, height } }),
    fromLocationId: from_location_id,
    toLocationId: to_location_id,
  }
}
