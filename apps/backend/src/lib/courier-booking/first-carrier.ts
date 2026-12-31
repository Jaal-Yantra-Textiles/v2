import { resolveRunGoodsLocation } from "../../workflows/production-runs/create-production-run-transfer"
import { transferParcelEnds, type ParcelEnds } from "./book"
import { indiaPostBooker } from "./booker"

/**
 * India Post on JYT's contract comes first when both ends are in India (founder
 * 2026-12-31). The parcel's own weight and size are asked by the price route:
 * its "not_offered" has the line to show, and the form goes back to the others.
 */
export type FirstCarrier = { carrier: "india_post" | null; reason: string | null }

const inIndia = (a: ParcelEnds["from"]) =>
  String(a?.country || "IN").toUpperCase() === "IN" && /^[1-9]\d{5}$/.test(String(a?.pincode ?? "").trim())

/** PURE. `ends` null = they could not be read. */
export function chooseFirstCarrier(input: {
  switched_on: boolean
  to_customer: boolean
  place_set: boolean
  ends: ParcelEnds | null
}): FirstCarrier {
  const no = (reason: string): FirstCarrier => ({ carrier: null, reason })
  if (input.to_customer) return no("India Post can't be booked for a customer's order.")
  if (!input.switched_on) return no("India Post is switched off just now.")
  if (!input.place_set) return no("Choose where the pieces go first.")
  if (!input.ends) return no("The addresses could not be read.")
  if (!inIndia(input.ends.from)) return no("The place it leaves from has no valid Indian pincode.")
  if (!inIndia(input.ends.to)) return no("The place it goes to has no valid Indian pincode.")
  return { carrier: "india_post", reason: null }
}

export async function firstCarrier(container: any, run: any): Promise<FirstCarrier> {
  const to_customer = run.send_to_kind === "customer"
  const switched_on = !!indiaPostBooker()
  const to = to_customer ? null : run.send_to_location_id ?? null
  const ends =
    switched_on && to
      ? await resolveRunGoodsLocation(container, run)
          .then((from) => (from ? transferParcelEnds(container, { fromLocationId: from, toLocationId: to }) : null))
          .catch(() => null)
      : null
  return chooseFirstCarrier({ switched_on, to_customer, place_set: !!to, ends })
}
