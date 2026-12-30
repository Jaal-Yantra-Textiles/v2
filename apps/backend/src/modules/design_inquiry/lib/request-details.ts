import type { EstimateFacets } from "./estimate"

/**
 * What makers used to ask by hand after a price request (founder, 2026-12-31):
 * how many of each size, washing, the shrinkage test, a reference piece. PURE.
 * They live in the request's `facets`, so an approved sample carries them to
 * the full order. "undecided" is an answer the maker is shown, not a gap.
 */
export const WASHING = ["washed", "not_washed", "undecided"] as const
export const SHRINKAGE_TEST = ["maker", "lab", "not_needed", "undecided"] as const

export type RequestSize = {
  label: string
  pieces: number
  /** Copied from the design when asked; null = the producer has not given them. */
  measurements?: Record<string, number | string> | null
  /** Null when the design never said which. */
  unit?: "cm" | "in" | null
}

export type RequestDetails = {
  sizes?: RequestSize[] | null
  /** On a sample: the sizes of the full order. */
  full_sizes?: RequestSize[] | null
  washing?: (typeof WASHING)[number] | null
  shrinkage_test?: (typeof SHRINKAGE_TEST)[number] | null
  sends_reference_piece?: boolean | null
}

export const sizeKey = (label: string) => label.trim().toLowerCase()

/** "S 10, M 20" — for every place that shows one line. */
export const sizesText = (sizes: Pick<RequestSize, "label" | "pieces">[]) =>
  sizes.map((s) => `${s.label} ${s.pieces}`).join(", ").slice(0, 200)

/** Why these sizes cannot be sent, or null. Sizes are optional; given, they must add up. */
export function sizesProblem(sizes: RequestSize[] | null | undefined, pieces: number, what = "pieces"): string | null {
  if (!sizes?.length) return null
  const seen = new Set<string>()
  for (const s of sizes) {
    const key = sizeKey(s.label)
    if (seen.has(key)) return `The size ${s.label} is there twice`
    seen.add(key)
  }
  const sum = sizes.reduce((n, s) => n + s.pieces, 0)
  return sum === pieces ? null : `The sizes add up to ${sum}, and you asked for ${pieces} ${what}`
}

export type DesignSizeLike = {
  label: string
  measurements: Record<string, number | string> | null
  unit: "cm" | "in" | null
}

/** Empty, zero or not a figure is "not given", never a measurement of 0. */
export function givenMeasurements(raw: unknown): Record<string, number | string> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const out: Record<string, number | string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number" ? v > 0 && Number.isFinite(v) : typeof v === "string" && v.trim() && Number(v) !== 0) {
      out[k] = v as number | string
    }
  }
  return Object.keys(out).length ? out : null
}

/** The sizes as sent, with what the design says of each. A size the design does not have throws. */
export function withDesignSizes(sizes: RequestSize[] | null | undefined, design: DesignSizeLike[]): RequestSize[] | null {
  if (!sizes?.length) return null
  const have = new Map(design.map((d) => [sizeKey(d.label), d]))
  return sizes.map((s) => {
    const own = have.get(sizeKey(s.label))
    if (!own) throw new Error(`Add the size ${s.label} to this design first, then choose it here`)
    return { label: own.label, pieces: s.pieces, measurements: own.measurements, unit: own.measurements ? own.unit : null }
  })
}

/** `size` in words follows the sizes picked; the old free text stays when none were. */
export function withSizeText<T extends EstimateFacets>(facets: T): T {
  return facets.sizes?.length ? { ...facets, size: sizesText(facets.sizes) } : facets
}

/**
 * The full order after a sample: its own sizes. A sample's sizes say nothing
 * about the order's, so without them the size is open again.
 */
export function fullOrderSizes(facets: EstimateFacets): Partial<EstimateFacets> {
  const { sizes, full_sizes } = facets
  if (full_sizes?.length) return { sizes: full_sizes, full_sizes: null, size: sizesText(full_sizes) }
  return sizes?.length ? { sizes: null, full_sizes: null, size: null } : {}
}
