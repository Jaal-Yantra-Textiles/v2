import { estimateTotal } from "./estimate"
import type { RequestMaterial, SamplePurpose } from "./sample"

/**
 * A sample asked for before its fabric is chosen (founder, 2026-12-31). PURE.
 *
 * The request lists fabrics as OPTIONS and the producer picks exactly one
 * before accepting a price. Options are alternatives: never added up. A
 * request without `pick_one_fabric` uses all of its materials, as always.
 */
export type FabricPickRow = {
  pick_one_fabric?: boolean | null
  picked_fabric_id?: string | null
  facets?: { materials?: RequestMaterial[] | null } | null
}

export const NO_FABRIC_PICKED = "Pick one of the fabrics first"

/** The words where a request shows its material in one line. */
export const optionsText = (names: string[]): string =>
  names.length === 1 ? names[0] : `The producer picks one of these: ${names.join(", ")}`

/** Why these fabrics cannot be a choice, or null. */
export function fabricOptionsProblem(input: {
  pick_one_fabric?: boolean | null
  purpose?: SamplePurpose | null
  after_inquiry_id?: string | null
  materials?: RequestMaterial[] | null
}): string | null {
  if (!input.pick_one_fabric) return null
  if (input.purpose !== "sample") return "Only a sample can be asked for before the fabric is picked"
  if (input.after_inquiry_id) return "The fabrics to pick from belong to the first stage"
  const materials = input.materials ?? []
  if (!materials.length) return "List the fabrics to pick from"
  const ids = materials.map((m) => m.inventory_item_id)
  if (ids.some((id) => !id)) return "Add every fabric to the design first, so it can be picked"
  if (new Set(ids).size !== ids.length) return "The same fabric is listed twice"
  return null
}

/** The picked fabric, or null while none is picked. */
export const pickedFabric = (inquiry: FabricPickRow | null | undefined): RequestMaterial | null =>
  (inquiry?.pick_one_fabric &&
    inquiry.picked_fabric_id &&
    (inquiry.facets?.materials ?? []).find((m) => m.inventory_item_id === inquiry.picked_fabric_id)) ||
  null

/** What the sample is really made from: the picked one, none while it is open, or all of an ordinary request's. */
export function materialsInUse(inquiry: FabricPickRow | null | undefined): RequestMaterial[] {
  if (!inquiry?.pick_one_fabric) return inquiry?.facets?.materials ?? []
  const picked = pickedFabric(inquiry)
  return picked ? [picked] : []
}

/** The ask as it goes on after the sample: only the fabric it was made from. */
export function facetsInUse<T extends { material?: string | null; materials?: RequestMaterial[] | null }>(
  inquiry: FabricPickRow & { facets?: T | null }
): T {
  const facets = inquiry.facets as T
  const picked = pickedFabric(inquiry)
  if (!picked) return facets
  const listed = optionsText((facets.materials ?? []).map((m) => m.name)).slice(0, 200)
  return { ...facets, materials: [picked], material: facets.material === listed ? picked.name : facets.material }
}

export type FabricPrice = { inventory_item_id: string; unit_price: number }

type Answer = {
  indicative_price?: unknown
  unit_price?: unknown
  setup_fee?: unknown
  quantity?: unknown
  fabric_prices?: FabricPrice[] | null
}

/** The maker's price for the sample in this fabric: their own figure for it, else their one price. */
export function makingIn(answer: Answer, itemId: string | null | undefined): { unit_price: number; total: number } {
  const own = itemId ? (answer.fabric_prices ?? []).find((p) => p.inventory_item_id === itemId) : undefined
  return own
    ? { unit_price: Number(own.unit_price), total: estimateTotal(Number(own.unit_price), Number(answer.quantity ?? 1), Number(answer.setup_fee ?? 0)) }
    : { unit_price: Number(answer.unit_price), total: Number(answer.indicative_price) }
}

/**
 * The maker names a fabric by its place in the list: they never see the stock
 * item. What to save; left out = as it was, null or empty = one price for all.
 * Throws in words.
 */
export function fabricPricesFromMaker(
  inquiry: FabricPickRow,
  wanted: { option: number; unit_price: number }[] | null | undefined
): { fabric_prices?: FabricPrice[] | null } {
  if (wanted === undefined) return {}
  if (!wanted?.length) return inquiry.pick_one_fabric ? { fabric_prices: null } : {}
  if (!inquiry.pick_one_fabric) throw new Error("This request has one price for all its fabric")
  const materials = inquiry.facets?.materials ?? []
  if (new Set(wanted.map((w) => w.option)).size !== wanted.length) throw new Error("Give one price for each fabric")
  return {
    fabric_prices: wanted.map((w) => {
      const id = materials[w.option]?.inventory_item_id
      if (!id) throw new Error("That fabric is not on this request")
      return { inventory_item_id: id, unit_price: w.unit_price }
    }),
  }
}
