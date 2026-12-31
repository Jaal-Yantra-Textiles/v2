import { r2, shareOf } from "./paise"

/**
 * A maker's own fabric on their job (founder, 2026-12-31). PURE.
 *
 * It is on the maker's bill beside their work, for the metres it uses: JYT's
 * smallest amount is about JYT's rolls and does not apply. The maker gets all
 * of its cost.
 */
export type OwnFabricPrice = {
  metres: number
  price_per_metre: number
  cost: number
  fee: number
  gst: number
  /** On the producer's bill, in whole rupees. */
  amount: number
  /** Of that, the maker's. */
  maker: number
}
export type OwnFabricOnJob = OwnFabricPrice & { offer_id: string; name: string; metres_per_piece: number }

/** What JYT adds to a maker's own fabric. None: the 20% of a sample is on JYT's fabric and on the work. Changed here and nowhere else. */
export const ownFabricFee = (_cost: number): number => 0

/** GST on it. On top of the maker's price, and kept apart from their pay until the accountant says who files it. */
export const ownFabricGst = (cost: number, fee: number, gstBps: number): number => shareOf(r2(cost + fee), gstBps)

export function priceOwnFabric(input: { price_per_metre: number; metres_per_piece: number; pieces: number; gst_bps: number }): OwnFabricPrice {
  const metres = ownFabricMetres(input.metres_per_piece, input.pieces)
  const cost = r2(metres * input.price_per_metre)
  const fee = ownFabricFee(cost)
  const gst = ownFabricGst(cost, fee, input.gst_bps)
  return { metres, price_per_metre: input.price_per_metre, cost, fee, gst, amount: Math.round(r2(cost + fee + gst)), maker: cost }
}

/** To the millimetre: a float column gives 1.7 back as 1.70000005. */
export const ownFabricMetres = (perPiece: number, pieces: number): number => Math.round(Math.round(perPiece * 1000) * pieces) / 1000

export const ownFabricOnJob = (job: { own_fabric?: unknown } | null | undefined): OwnFabricOnJob | null => (job?.own_fabric as OwnFabricOnJob | null) ?? null

/** For part of the pieces, when only those are made again. */
export const partOfOwnFabric = (own: OwnFabricOnJob | null, share: number): OwnFabricOnJob | null =>
  own && {
    ...own,
    metres: Math.round(own.metres * share * 1000) / 1000,
    cost: r2(own.cost * share),
    fee: r2(own.fee * share),
    gst: r2(own.gst * share),
    amount: r2(own.amount * share),
    maker: r2(own.maker * share),
  }

/** As the producer, the maker or staff read it on a bill. */
export const ownFabricView = (job: { own_fabric?: unknown } | null | undefined) => {
  const own = ownFabricOnJob(job)
  if (!own) return null
  const { offer_id: _id, maker: _maker, ...rest } = own
  return rest
}
