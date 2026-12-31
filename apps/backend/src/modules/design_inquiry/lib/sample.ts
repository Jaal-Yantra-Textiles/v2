import { type FabricMode, materialWords } from "./fabric-options"
import { fullOrderSizes } from "./request-details"
import { estimateTotal, prefillFromRates, type EstimateFacets, type EstimatePrefill, type RateLike } from "./estimate"

/**
 * A sample before the full order, and the materials an ask names. PURE: the
 * producer's request, the maker's form, the approval and the lists all use it.
 */

export type MaterialSource = "jyt" | "partner" | "own" | "maker"
export const MATERIAL_SOURCES = ["jyt", "partner", "own", "maker"] as const

/** One material of the ask. The item id and the source are the producer's own business. */
export type RequestMaterial = {
  inventory_item_id?: string | null
  name: string
  metres_per_piece?: number | null
  source: MaterialSource
  /** Only on a sample made in each fabric: how many pieces in this one. */
  pieces?: number | null
}

/** How many of the asked pieces use this fabric: all of them, unless the sample is made in each fabric. */
export const piecesIn = (m: Pick<RequestMaterial, "pieces"> | null | undefined, asked: number): number => m?.pieces ?? asked

export type SamplePurpose = "production" | "sample"

const cm = (n: number) => Math.round(n * 100) / 100

export const metresFor = (perPiece: number | null | undefined, pieces: number): number | null =>
  Number(perPiece) > 0 && pieces > 0 ? cm(Number(perPiece) * pieces) : null

/**
 * The ask as a MAKER may read it: each material's name and metres. Never the
 * stock item or who it is bought from. `you_supply` is the one thing about the
 * source that is the maker's business.
 */
export function facetsForMaker(
  facets: any,
  fullQuantity?: number | null,
  /** The producer picks one of the materials; `picked_id` once this maker's price is accepted. */
  pick?: { picked_id: string | null } | null
) {
  if (!facets) return null
  const { materials, ...rest } = facets
  if (!Array.isArray(materials) || !materials.length) return rest
  const picked = pick?.picked_id ? (materials as RequestMaterial[]).find((m) => m.inventory_item_id === pick.picked_id) : null
  return {
    ...rest,
    ...(pick ? { pick_one_fabric: true, picked_fabric: picked?.name ?? null } : {}),
    materials: (materials as RequestMaterial[]).map((m) => ({
      name: m.name,
      metres_per_piece: m.metres_per_piece ?? null,
      ...(m.pieces ? { pieces: m.pieces } : {}),
      metres: metresFor(m.metres_per_piece, piecesIn(m, Number(facets.quantity))),
      // Made in each fabric, only one goes on to the full order.
      ...(fullQuantity && !m.pieces ? { full_metres: metresFor(m.metres_per_piece, fullQuantity) } : {}),
      you_supply: m.source === "maker",
    })),
  }
}

/** `material` in words, for every place that shows one line: what was typed, else the names. */
export function withMaterialText<T extends EstimateFacets & { materials?: RequestMaterial[] | null }>(facets: T, mode?: FabricMode): T {
  if (facets.material?.trim() || !facets.materials?.length) return facets
  return { ...facets, material: materialWords(facets.materials, mode) }
}

/** The full order asks for exactly what the sample did, in the full quantity and its own sizes. */
export const fullOrderFacets = <T extends EstimateFacets>(facets: T, fullQuantity: number): T => ({
  ...facets,
  ...fullOrderSizes(facets),
  quantity: fullQuantity,
})

/**
 * A sample's two prices are prefilled ONLY from a per-piece rate that covers
 * that quantity. A rate for 80 pieces says nothing about one, so the form
 * opens empty instead, never at 0.
 */
export function prefillForQuantity(
  rates: RateLike[],
  facets: Pick<EstimateFacets, "technique" | "quantity">
): EstimatePrefill | null {
  const covering = rates.filter(
    (r) =>
      ["piece", "set"].includes(r.unit) &&
      Number(r.price_low) > 0 &&
      (r.min_qty == null || facets.quantity >= r.min_qty) &&
      (r.max_qty == null || facets.quantity <= r.max_qty)
  )
  return prefillFromRates(covering, facets)
}

/** Why this sample ask makes no sense, or null. */
export function sampleQuantityProblem(input: {
  purpose?: SamplePurpose | null
  quantity: number
  full_quantity?: number | null
}): string | null {
  if (input.purpose !== "sample") {
    return input.full_quantity ? "Only a sample request has a full order quantity" : null
  }
  if (!input.full_quantity) return "Say how many pieces the full order will be"
  if (input.full_quantity <= input.quantity) return "The full order must be more pieces than the sample"
  return null
}

export type FullOrderAnswer = { unit_price: number; setup_fee?: number | null; lead_time_days?: number | null }

/**
 * How long the full order's price given with a sample holds (founder,
 * 2026-12-31): 90 days from the day the maker gave it, or last gave it again;
 * once the sample is approved, 14 days from that, but never past the 90.
 * Every other estimate keeps its own 14 days.
 */
export const FULL_PRICE_MAX_DAYS = 90
export const FULL_PRICE_DAYS_AFTER_APPROVAL = 14
const DAY_MS = 24 * 60 * 60 * 1000

export const fullPriceUntil = (givenAt: Date): Date => new Date(givenAt.getTime() + FULL_PRICE_MAX_DAYS * DAY_MS)

export const fullPriceUntilOnceApproved = (until: Date | string, approvedAt: Date): Date =>
  new Date(Math.min(new Date(until).getTime(), approvedAt.getTime() + FULL_PRICE_DAYS_AFTER_APPROVAL * DAY_MS))

/** Days the full price holds from an approval today; null when it ends sooner than that, so none are promised. */
export const daysIfApproved = (until: Date | string | null | undefined, now: Date): number | null =>
  until && new Date(until).getTime() >= now.getTime() + FULL_PRICE_DAYS_AFTER_APPROVAL * DAY_MS ? FULL_PRICE_DAYS_AFTER_APPROVAL : null

/** The maker's price for the full order, worked out from its parts. Throws in words. */
export function fullOrderPrice(answer: FullOrderAnswer | null | undefined, fullQuantity: number, submittedAt: Date) {
  if (!answer || !(Number(answer.unit_price) > 0)) {
    throw new Error(`Give your price per piece for the full order of ${fullQuantity} too`)
  }
  const setup_fee = answer.setup_fee ?? 0
  return {
    quantity: fullQuantity,
    unit_price: answer.unit_price,
    setup_fee,
    total: estimateTotal(answer.unit_price, fullQuantity, setup_fee),
    lead_time_days: answer.lead_time_days ?? null,
    firm_until: fullPriceUntil(submittedAt),
  }
}

/** Is the full order's price still the maker's word today? */
export const fullPriceHolds = (price: { firm_until?: Date | string | null } | null | undefined, now: Date): boolean =>
  !!price?.firm_until && new Date(price.firm_until).getTime() >= now.getTime()

/**
 * On a full order that came from an approved sample the price is agreed. While
 * it holds, the maker may lower it or say no, not raise it.
 */
export function raisesAgreedPrice(
  agreed: { unit_price?: unknown; setup_fee?: unknown; quantity?: unknown; firm_until?: Date | string | null; submitted_at?: unknown },
  next: { unit_price: number | null; setup_fee: number | null; quantity: number | null },
  now: Date
): boolean {
  if (!agreed.submitted_at || agreed.unit_price == null || !fullPriceHolds(agreed, now)) return false
  return (
    Number(next.unit_price) > Number(agreed.unit_price) ||
    Number(next.setup_fee ?? 0) > Number(agreed.setup_fee ?? 0) ||
    Number(next.quantity) !== Number(agreed.quantity)
  )
}

export type SampleStageLike = {
  accepted: boolean
  job_state: string | null
  /** The producer reported failed pieces after passing it, and that is not settled. */
  report_open?: boolean
}

/** Why the producer cannot decide on the sample yet, or null. */
export function whySampleNotDecidable(input: {
  purpose: string
  cancelled: boolean
  is_last: boolean
  decided: string | null
  stages: SampleStageLike[]
}): string | null {
  if (input.purpose !== "sample") return "This request is not for a sample"
  if (input.decided) return input.decided === "approve" ? "This sample is already approved" : "You already stopped after this sample"
  if (input.cancelled) return "This request was cancelled"
  if (!input.is_last) return "Decide after the last stage of the sample is done"
  if (!input.stages.every((s) => s.accepted)) return "The sample has not been made yet"
  if (input.stages.some((s) => s.job_state === "with_jyt_inspection")) return "JYT is inspecting the sample. Decide when our report is in"
  if (!input.stages.every((s) => s.job_state === "checked")) {
    return "Check the sample first: the full order can only follow a sample that passed"
  }
  if (input.stages.some((s) => s.report_open)) return "You reported a problem with this sample. Decide once that is settled"
  return null
}
