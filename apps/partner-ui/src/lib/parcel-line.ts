import { type PlanStep, type Say, parcelNumber, parcelWord } from "./design-plan"

/** A parcel as the server reads it (`Parcel`): only what a line about it needs. */
export type PortalParcel = {
  state: string
  carrier_name: string | null
  tracking_number: string | null
  tracking_link: string | null
  tracking_available?: boolean
  by_hand?: boolean
  own_courier?: boolean
  problem?: string | null
}

const asPlanParcel = (p: PortalParcel): NonNullable<PlanStep["parcel"]> => ({
  state: p.state,
  carrier: p.carrier_name,
  tracking_number: p.tracking_number,
  tracking_url: p.tracking_link,
  // By hand or the maker's own courier: there is no tracking to wait for.
  tracking_available: !!p.tracking_available || !!p.by_hand || !!p.own_courier,
  waiting_for_jyt: p.problem === "waiting_for_courier",
})

/**
 * One line about a parcel, the same words on every screen: courier and number
 * (with its link when it is a safe one), and where it is. Null when there is
 * nothing to say.
 */
export const parcelLine = (
  p: PortalParcel | null | undefined,
  t: Say
): { number: { text: string; href: string | null } | null; where: string | null } | null => {
  if (!p) return null
  const plan = asPlanParcel(p)
  const number = parcelNumber(plan)
  const where = parcelWord(plan, t)
  return number || where ? { number, where } : null
}
