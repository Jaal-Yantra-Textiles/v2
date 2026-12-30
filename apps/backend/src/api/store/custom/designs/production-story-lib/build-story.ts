/**
 * Pure helpers that shape a public-safe "production story" for a design.
 *
 * The v1 storefront told a design's story through its task list
 * (`designs.tasks.*`). Work is now tracked as PRODUCTION RUNS, so the story
 * adapts to: production runs (status/activity) + energy/consumption + people
 * + raw materials.
 *
 * PUBLIC-SAFE: this shape intentionally OMITS all money (per-unit cost,
 * partner cost estimates, cost_breakdown amounts). It surfaces only the
 * STORY facts — run status, energy used (kWh / L / m³), labor hours,
 * materials consumed, and who made it. Keep it money-free; the admin/partner
 * surfaces own the cost view.
 */

import type { StorySupplier } from "../../../../../lib/material-suppliers"

export type ProductionStoryActivity = {
  id: string
  activity_type: string
  kind: string
  summary: string | null
  created_at: string | null
}

export type ProductionStoryRun = {
  id: string
  /** Stage runs hang off one root run per batch; null on the root itself. */
  parent_run_id: string | null
  status: string
  run_type: string
  quantity: number | null
  produced_quantity: number | null
  rejected_quantity: number | null
  started_at: string | null
  finished_at: string | null
  completed_at: string | null
  created_at: string | null
  activity: ProductionStoryActivity[]
}

export type EnergySummary = {
  electricity_kwh: number
  water_liters: number
  gas_cubic_meters: number
}

export type MaterialConsumed = {
  raw_material_id: string | null
  name: string | null
  unit_of_measure: string
  quantity: number
}

export type ConsumptionSummary = {
  energy: EnergySummary
  labor_hours: number
  materials_consumed: MaterialConsumed[]
  total_logs: number
}

export type StoryPerson = { id: string; name: string | null; role: string | null }
export type StoryPartner = {
  id: string
  name: string | null
  /** The stage they do on this design (#2306): "stitching", "supplier", … */
  stage_role: string | null
}
export type StoryMaterial = {
  id: string
  name: string | null
  composition: string | null
  color: string | null
  media: unknown
  material_type: string | null
  /** Who supplied it, from the purchase orders that bought it (#2442). */
  supplier: StorySupplier | null
}

export type ProductionStory = {
  design_id: string
  runs: ProductionStoryRun[]
  consumption: ConsumptionSummary
  people: StoryPerson[]
  partners: StoryPartner[]
  materials: StoryMaterial[]
}

// consumption_type buckets — mirror src/modules/production_runs/cost-summary.ts
const MATERIAL_TYPES = ["sample", "production", "wastage"]
const ENERGY_ELECTRICITY = "energy_electricity"
const ENERGY_WATER = "energy_water"
const ENERGY_GAS = "energy_gas"
const LABOR = "labor"

type RawLog = {
  consumption_type?: string | null
  quantity?: number | null
  unit_of_measure?: string | null
  raw_material_id?: string | null
}

/**
 * Aggregate consumption logs into a public-safe summary (no money).
 * - energy_* → energy totals (kWh / L / m³, by the row's own quantity)
 * - labor    → labor_hours
 * - sample/production/wastage → materials_consumed, grouped by
 *   (raw_material_id + unit_of_measure)
 */
export function summarizeConsumption(
  logs: RawLog[],
  rawMaterialNames: Record<string, string | null> = {}
): ConsumptionSummary {
  const energy: EnergySummary = {
    electricity_kwh: 0,
    water_liters: 0,
    gas_cubic_meters: 0,
  }
  let labor_hours = 0
  const materialGroups = new Map<string, MaterialConsumed>()

  for (const log of logs || []) {
    const type = log.consumption_type ?? ""
    const qty = typeof log.quantity === "number" ? log.quantity : 0

    if (type === ENERGY_ELECTRICITY) {
      energy.electricity_kwh += qty
    } else if (type === ENERGY_WATER) {
      energy.water_liters += qty
    } else if (type === ENERGY_GAS) {
      energy.gas_cubic_meters += qty
    } else if (type === LABOR) {
      labor_hours += qty
    } else if (MATERIAL_TYPES.includes(type)) {
      const rmId = log.raw_material_id ?? null
      const uom = log.unit_of_measure ?? "Other"
      const key = `${rmId ?? "unknown"}::${uom}`
      const existing = materialGroups.get(key)
      if (existing) {
        existing.quantity += qty
      } else {
        materialGroups.set(key, {
          raw_material_id: rmId,
          name: rmId ? rawMaterialNames[rmId] ?? null : null,
          unit_of_measure: uom,
          quantity: qty,
        })
      }
    }
  }

  return {
    energy,
    labor_hours,
    materials_consumed: Array.from(materialGroups.values()),
    total_logs: (logs || []).length,
  }
}

type RawRun = Record<string, any>
type RawActivity = Record<string, any>

/**
 * The ONLY run activities a shopper may see, and the words they see.
 *
 * `production_run_activity` is an internal log: partner reminders
 * (`reminder_sent`: assignment_pending / not_started / idle), admin notes
 * (free text), system rows. All of it used to reach the product page. A
 * stage appears here only if it is a lifecycle event in this allowlist; the
 * label is ours, never the stored `summary`, which is written for admins.
 */
export const PUBLIC_LIFECYCLE_LABELS: Record<string, string> = {
  sent_to_partner: "Sent to the maker",
  accepted: "Accepted by the maker",
  accepted_by_admin: "Accepted by the maker",
  started: "Work started",
  started_by_admin: "Work started",
  finished: "Work finished",
  finished_by_admin: "Work finished",
  completed: "Completed",
}

export function toPublicActivity(a: RawActivity): ProductionStoryActivity | null {
  if (a?.activity_type !== "lifecycle_event") return null
  const label = PUBLIC_LIFECYCLE_LABELS[String(a.kind ?? "")]
  if (!label) return null
  return {
    id: a.id,
    activity_type: a.activity_type,
    kind: a.kind,
    summary: label,
    created_at: toIso(a.created_at),
  }
}
type RawPersonLink = Record<string, any>
type RawPartner = Record<string, any>
type RawInventoryItem = Record<string, any>

const toIso = (v: any): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v)

function personName(p: RawPersonLink): string | null {
  const first = p?.first_name ?? ""
  const last = p?.last_name ?? ""
  const full = `${first} ${last}`.trim()
  return full.length ? full : null
}

export type BuildStoryInput = {
  designId: string
  runs: RawRun[]
  activitiesByRun: Record<string, RawActivity[]>
  logs: RawLog[]
  /** rows from the designs-person link entryPoint (person + extra `role`) */
  personLinks: RawPersonLink[]
  /** design ↔ partner link rows (partner + `stage_role`), or bare partners */
  partners: RawPartner[]
  inventoryItems: RawInventoryItem[]
  /** raw material id → supplier, from `loadMaterialSuppliers` */
  suppliers?: Record<string, StorySupplier>
}

/** Assemble the full public-safe production story. */
export function buildProductionStory(input: BuildStoryInput): ProductionStory {
  const {
    designId,
    runs,
    activitiesByRun,
    logs,
    personLinks,
    partners,
    inventoryItems,
    suppliers = {},
  } = input

  // Materials: flatten inventory_items.raw_materials, de-dup by raw material id
  const materialMap = new Map<string, StoryMaterial>()
  const rawMaterialNames: Record<string, string | null> = {}
  for (const inv of inventoryItems || []) {
    // raw_materials may arrive as a single object (belongsTo) or a list —
    // normalize so de-dup works either way.
    const rawRms = inv?.raw_materials
    const rms = Array.isArray(rawRms) ? rawRms : rawRms ? [rawRms] : []
    for (const rm of rms) {
      if (!rm?.id || materialMap.has(rm.id)) continue
      rawMaterialNames[rm.id] = rm.name ?? null
      materialMap.set(rm.id, {
        id: rm.id,
        name: rm.name ?? null,
        composition: rm.composition ?? null,
        color: rm.color ?? null,
        media: rm.media ?? null,
        material_type: rm.material_type?.name ?? null,
        supplier: suppliers[rm.id] ?? null,
      })
    }
  }

  const storyRuns: ProductionStoryRun[] = (runs || []).map((r) => ({
    id: r.id,
    parent_run_id: r.parent_run_id ?? null,
    status: r.status,
    run_type: r.run_type,
    quantity: r.quantity ?? null,
    produced_quantity: r.produced_quantity ?? null,
    rejected_quantity: r.rejected_quantity ?? null,
    started_at: toIso(r.started_at),
    finished_at: toIso(r.finished_at),
    completed_at: toIso(r.completed_at),
    created_at: toIso(r.created_at),
    activity: (activitiesByRun[r.id] || [])
      .map(toPublicActivity)
      .filter((a): a is ProductionStoryActivity => a !== null),
  }))

  const people: StoryPerson[] = (personLinks || [])
    .map((link) => {
      const person = link?.person ?? link
      if (!person?.id) return null
      return {
        id: person.id,
        name: personName(person),
        role: link?.role ?? null,
      }
    })
    .filter(Boolean) as StoryPerson[]

  const storyPartners: StoryPartner[] = (partners || [])
    .map((row) => ({ partner: row?.partner ?? row, stage_role: row?.stage_role ?? null }))
    .filter(({ partner }) => partner?.id)
    .map(({ partner, stage_role }) => ({
      id: partner.id,
      name: partner.name ?? null,
      stage_role,
    }))

  return {
    design_id: designId,
    runs: storyRuns,
    consumption: summarizeConsumption(logs, rawMaterialNames),
    people,
    partners: storyPartners,
    materials: Array.from(materialMap.values()),
  }
}

export type JourneyStep = { id: string; label: string; date: string | null }

/**
 * Merge every run's public activity into one chronological journey. Runs come
 * as a parent + one child per partner assignment, so the same stage can be
 * logged more than once: de-dup by label + date (ISO dates sort lexically).
 */
export function mergeJourney(runs: ProductionStoryRun[]): JourneyStep[] {
  const seen = new Set<string>()
  const steps: JourneyStep[] = []
  for (const run of runs || []) {
    for (const a of run.activity || []) {
      const label = (a.summary || "").trim()
      if (!label) continue
      const key = `${label.toLowerCase()}__${a.created_at ?? ""}`
      if (seen.has(key)) continue
      seen.add(key)
      steps.push({ id: a.id, label, date: a.created_at })
    }
  }
  return steps.sort((x, y) => (x.date ?? "").localeCompare(y.date ?? ""))
}

/**
 * The environmental cost of ONE piece, from measured energy logs only: the
 * design's electricity / water / gas totals divided by the pieces made.
 * `measured: false` when nothing was logged or no piece is counted yet; the
 * page then says "not yet measured" rather than showing a made-up zero.
 */
export type StoryImpact = {
  measured: boolean
  pieces_made: number
  per_piece: EnergySummary | null
}

/**
 * Pieces made, counted conservatively. A design's runs do not map one batch to
 * one root: Cherry's apron has a separate root run per stage (stitching at
 * Sharlho, embroidery at Embroprint), each counting the SAME 2 pieces. So per
 * run type (sample / production) we take the LARGEST completed count rather
 * than adding runs up. A genuine re-run is undercounted, which makes the
 * per-piece figure read high, never low (founder, 2026-10-22).
 */
export function piecesMade(runs: ProductionStoryRun[]): number {
  const byType = new Map<string, number>()
  for (const r of runs || []) {
    if (r.status !== "completed") continue
    const made = typeof r.produced_quantity === "number" ? r.produced_quantity : 0
    if (made <= 0) continue
    const type = r.run_type || "production"
    byType.set(type, Math.max(byType.get(type) ?? 0, made))
  }
  let total = 0
  for (const n of byType.values()) total += n
  return total
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function storyImpact(story: ProductionStory): StoryImpact {
  const pieces = piecesMade(story.runs)
  const e = story.consumption.energy
  const any = e.electricity_kwh > 0 || e.water_liters > 0 || e.gas_cubic_meters > 0
  if (!any || pieces <= 0) {
    return { measured: false, pieces_made: pieces, per_piece: null }
  }
  return {
    measured: true,
    pieces_made: pieces,
    per_piece: {
      electricity_kwh: round2(e.electricity_kwh / pieces),
      water_liters: round2(e.water_liters / pieces),
      gas_cubic_meters: round2(e.gas_cubic_meters / pieces),
    },
  }
}

export type ProductionStoryTeaser = ProductionStory & {
  /** First and last step only; the rest is counted, not shown. */
  journey: { steps: JourneyStep[]; hidden_steps: number }
  /** Measured energy / water / gas per piece (founder, 2026-10-21). */
  impact: StoryImpact
}

const EMPTY_CONSUMPTION: ConsumptionSummary = {
  energy: { electricity_kwh: 0, water_liters: 0, gas_cubic_meters: 0 },
  labor_hours: 0,
  materials_consumed: [],
  total_logs: 0,
}

/**
 * What the PUBLIC route returns: enough to sell, not the whole making story.
 *
 * Kept: run status and quantities, the maker partners, the raw materials, and
 * the measured energy / water / gas PER PIECE (`impact`).
 * Withheld (they travel only in the emailed story, to a shopper who asked):
 * every step between the first and the last, the people who made it, the
 * batch totals, labour hours and materials consumed. Withheld in the DATA, not
 * just hidden in the page, so a direct API call shows no more than the page.
 */
export function toStoryTeaser(story: ProductionStory): ProductionStoryTeaser {
  const all = mergeJourney(story.runs)
  const steps = all.length <= 2 ? all : [all[0], all[all.length - 1]]
  return {
    ...story,
    runs: story.runs.map((r) => ({ ...r, activity: [] })),
    people: [],
    consumption: EMPTY_CONSUMPTION,
    journey: { steps, hidden_steps: all.length - steps.length },
    impact: storyImpact(story),
  }
}
