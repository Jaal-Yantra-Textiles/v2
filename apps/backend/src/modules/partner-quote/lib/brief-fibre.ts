import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

/**
 * "What's in the price": the fibre inside a brief step (pashmina yarn in a
 * stole). The rate we track lives on a raw_materials row (`unit_cost` per its
 * `unit_of_measure`, in `cost_currency`); the step says how many grams one
 * piece uses. Shown to the buyer as a share of the step's price, never added
 * to the estimate: the workshop's rate already includes the yarn.
 */
export type BriefFibre = {
  material_id: string
  name: string
  composition: string | null
  /** Rate per kilogram, in `currency_code`. Null when the material isn't priced by weight. */
  per_kg: number | null
  currency_code: string | null
  grams: number
  /** Fibre cost of one piece; null when per_kg is unknown. */
  cost: number | null
  /** When the rate was last changed (the material row's updated_at). */
  as_of: string | null
  /** Where the rate came from, e.g. a market listing, when recorded. */
  source: string | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Per-kg rate from a raw material's unit cost and unit, or null if it isn't a weight unit. */
export const perKg = (unitCost: number | null | undefined, unit: string | null | undefined): number | null => {
  if (unitCost == null || !Number.isFinite(Number(unitCost))) return null
  const c = Number(unitCost)
  if (unit === "Kilogram") return c
  if (unit === "Gram") return c * 1000
  return null
}

/** Pure: the buyer-facing fibre line for one step, or null when the step names none. */
export const fibreView = (
  material: any | null | undefined,
  grams: number | null | undefined
): BriefFibre | null => {
  if (!material || grams == null || !(grams > 0)) return null
  const kg = perKg(material.unit_cost, material.unit_of_measure)
  const meta = (material.metadata ?? {}) as Record<string, unknown>
  return {
    material_id: material.id,
    name: material.name,
    composition: material.composition ?? null,
    per_kg: kg,
    currency_code: material.cost_currency ? String(material.cost_currency).toLowerCase() : null,
    grams,
    cost: kg != null ? round2((kg * grams) / 1000) : null,
    as_of: material.updated_at ? new Date(material.updated_at).toISOString() : null,
    source: typeof meta.rate_source === "string" ? meta.rate_source : null,
  }
}

export const FIBRE_FIELDS = ["id", "name", "composition", "unit_cost", "unit_of_measure", "cost_currency", "metadata", "updated_at"]

/** Load raw materials by id (never an unfiltered read). */
export const loadFibreMaterials = async (container: any, ids: string[]): Promise<Map<string, any>> => {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return new Map()
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "raw_materials", fields: FIBRE_FIELDS, filters: { id: unique } })
  return new Map((data as any[]).map((m) => [m.id, m]))
}

/** Refuse a fibre id that isn't a raw material, so a typo can't show the buyer nothing silently. */
export const assertFibreMaterials = async (container: any, ids: (string | null | undefined)[]) => {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))]
  if (!wanted.length) return
  const found = await loadFibreMaterials(container, wanted)
  const missing = wanted.filter((id) => !found.has(id))
  if (missing.length) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `Unknown raw material for fibre: ${missing.join(", ")}`)
  }
}
