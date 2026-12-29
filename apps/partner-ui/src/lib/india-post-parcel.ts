/**
 * Sending a parcel by India Post through JYT, for every form that offers it.
 * The postman always collects. The days and hours come from the server.
 */

export type IndiaPostPickupOffer = {
  /** YYYY-MM-DD: the first day a pickup can still be asked for. */
  first_date: string
  /** "HH:mm" India time, after which a pickup today can't be asked for. */
  today_before: string | null
  windows: string[]
}

export type IndiaPostParcel = {
  weight: string
  length: string
  breadth: string
  height: string
  /** YYYY-MM-DD, or "" for the first day possible. */
  pickupDate: string
}

export const EMPTY_PARCEL: IndiaPostParcel = { weight: "", length: "", breadth: "", height: "", pickupDate: "" }

/** Weighed, measured and with a possible day. The server decides again. */
export const isParcelReady = (p: IndiaPostParcel, offer: IndiaPostPickupOffer) =>
  [p.weight, p.length, p.breadth, p.height].every((v) => Number(v) > 0) &&
  (!p.pickupDate || p.pickupDate >= offer.first_date)

/** The body fields, the same on every route that sends a parcel. */
export const parcelBody = (p: IndiaPostParcel, offer: IndiaPostPickupOffer) => ({
  weight_grams: Number(p.weight),
  dimensions_cm: { length: Number(p.length), breadth: Number(p.breadth), height: Number(p.height) },
  pickup_date: p.pickupDate || offer.first_date,
})
