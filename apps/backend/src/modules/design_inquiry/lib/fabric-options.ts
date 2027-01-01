import { MedusaError } from "@medusajs/framework/utils"

import { estimateTotal } from "./estimate"
import type { RequestMaterial, SamplePurpose } from "./sample"

/**
 * How a request uses its fabrics (founder, 2026-12-31). PURE.
 *
 * - `all`: every one of them goes into the piece, as always.
 * - `pick_one`: a sample asked for before its fabric is chosen. The fabrics are
 *   OPTIONS and the producer picks exactly one before accepting a price.
 *   Alternatives: never added up.
 * - `each`: a sample made once in each fabric, `pieces` of each, on one bill.
 *   The full order's fabric is chosen when the sample is approved.
 */
export const FABRIC_MODES = ["all", "pick_one", "each"] as const
export type FabricMode = (typeof FABRIC_MODES)[number]

/** What a request body asks for; `pick_one_fabric` is the older word for `pick_one`. Throws in words. */
export function askedFabricMode(body: { fabric_mode?: FabricMode | null; pick_one_fabric?: boolean | null }): FabricMode {
  if (body.pick_one_fabric && body.fabric_mode && body.fabric_mode !== "pick_one") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Give fabric_mode or pick_one_fabric, not both")
  }
  return body.fabric_mode ?? (body.pick_one_fabric ? "pick_one" : "all")
}

export const picksOne = (i: { fabric_mode?: string | null } | null | undefined): boolean => i?.fabric_mode === "pick_one"
export const oneOfEach = (i: { fabric_mode?: string | null } | null | undefined): boolean => i?.fabric_mode === "each"

/** The most fabrics one sample is made in. */
export const MAX_EACH_FABRICS = 6

export type FabricPickRow = {
  fabric_mode?: string | null
  picked_fabric_id?: string | null
  facets?: { materials?: RequestMaterial[] | null } | null
}

export const NO_FABRIC_PICKED = "Pick one of the fabrics first"

/** The words where a request shows its material in one line. */
export const optionsText = (names: string[]): string =>
  names.length === 1 ? names[0] : `The producer picks one of these: ${names.join(", ")}`

/** `material` in words for this way of using the fabrics. */
export const materialWords = (materials: RequestMaterial[], mode?: string | null): string =>
  (mode === "pick_one"
    ? optionsText(materials.map((m) => m.name))
    : mode === "each"
      ? materials.map((m) => `${m.name} (${m.pieces} ${m.pieces === 1 ? "piece" : "pieces"})`).join(", ")
      : materials.map((m) => m.name).join(", ")
  ).slice(0, 200)

/** Why these fabrics cannot be a choice, or null. */
export function fabricOptionsProblem(input: {
  fabric_mode?: FabricMode | null
  purpose?: SamplePurpose | null
  after_inquiry_id?: string | null
  materials?: RequestMaterial[] | null
  quantity?: number
  sizes?: unknown[] | null
}): string | null {
  if (oneOfEach(input)) return eachFabricProblem(input)
  if ((input.materials ?? []).some((m) => m.pieces != null)) return "Pieces of one fabric are only said when the sample is made in each fabric"
  if (!picksOne(input)) return null
  if (input.purpose !== "sample") return "Only a sample can be asked for before the fabric is picked"
  if (input.after_inquiry_id) return "The fabrics to pick from belong to the first stage"
  const materials = input.materials ?? []
  if (!materials.length) return "List the fabrics to pick from"
  const ids = materials.map((m) => m.inventory_item_id)
  if (ids.some((id) => !id)) return "Add every fabric to the design first, so it can be picked"
  if (new Set(ids).size !== ids.length) return "The same fabric is listed twice"
  return null
}

/** Why a sample in each of these fabrics cannot be asked for, or null. */
function eachFabricProblem(input: {
  purpose?: SamplePurpose | null
  after_inquiry_id?: string | null
  materials?: RequestMaterial[] | null
  quantity?: number
  sizes?: unknown[] | null
}): string | null {
  if (input.purpose !== "sample") return "Only a sample can be made in several fabrics"
  if (input.after_inquiry_id) return "The fabrics belong to the first stage"
  const materials = input.materials ?? []
  if (materials.length < 2) return "List at least two fabrics to make the sample in"
  if (materials.length > MAX_EACH_FABRICS) return `A sample is made in at most ${MAX_EACH_FABRICS} fabrics`
  const ids = materials.map((m) => m.inventory_item_id)
  if (ids.some((id) => !id)) return "Add every fabric to the design first"
  if (new Set(ids).size !== ids.length) return "The same fabric is listed twice"
  const missing = materials.find((m) => !(Number(m.pieces) > 0))
  if (missing) return `Say how many pieces to make in ${missing.name}`
  const pieces = materials.reduce((n, m) => n + Number(m.pieces), 0)
  if (pieces !== input.quantity) return `The fabrics add up to ${pieces} pieces, and you asked for ${input.quantity}`
  if ((input.sizes?.length ?? 0) > 1) return "Samples in several fabrics are all made in one size"
  return null
}

/** The picked fabric, or null while none is picked. */
export const pickedFabric = (inquiry: FabricPickRow | null | undefined): RequestMaterial | null =>
  (picksOne(inquiry) &&
    inquiry!.picked_fabric_id &&
    (inquiry!.facets?.materials ?? []).find((m) => m.inventory_item_id === inquiry!.picked_fabric_id)) ||
  null

/** What the full order is made from: the fabric picked before the sample, or chosen when a sample in each was approved. */
export function fullOrderFabric(inquiry: FabricPickRow | null | undefined): RequestMaterial | null {
  const chosen = oneOfEach(inquiry) ? inquiry!.facets?.materials?.find((m) => m.inventory_item_id === inquiry!.picked_fabric_id) : null
  if (!chosen) return pickedFabric(inquiry)
  const { pieces: _sample, ...fabric } = chosen
  return fabric
}

/** The ask as it goes on after the sample: only the fabric it was made from. */
export function facetsInUse<T extends { material?: string | null; materials?: RequestMaterial[] | null }>(
  inquiry: FabricPickRow & { facets?: T | null }
): T {
  const facets = inquiry.facets as T
  const picked = fullOrderFabric(inquiry)
  if (!picked) return facets
  const listed = materialWords(facets.materials ?? [], inquiry.fabric_mode)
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
  if (!wanted?.length) return picksOne(inquiry) ? { fabric_prices: null } : {}
  if (!picksOne(inquiry)) throw new Error("This request has one price for all its fabric")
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
