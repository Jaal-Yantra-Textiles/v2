import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { PRODUCTION_RUNS_MODULE } from "./index"
import type ProductionRunService from "./service"
import { CONSUMPTION_LOG_MODULE } from "../consumption_log"
import type ConsumptionLogService from "../consumption_log/service"
import { ENERGY_RATES_MODULE } from "../energy_rates"
import type EnergyRateService from "../energy_rates/service"
import {
  pickEnergyRates,
  type EnergyRateLike,
  type PickedRate,
} from "../../lib/energy-rate-pick"

/**
 * Compute a production run's cost summary — material + energy + labor +
 * partner estimate → grand total + cost per unit. Extracted from the
 * admin cost-summary route so the partner-side route can reuse the exact
 * same computation (roadmap #6 Phase 5). Pure aside from the reads it
 * does; never mutates.
 */
export type RunCostSummary = {
  production_run_id: string
  design_id: string
  /**
   * What every figure below is DENOMINATED IN — the run's own `cost_currency`,
   * or null when the run never stated one (#1979).
   *
   * 🔴 This type used to carry no currency at all. Approval turns `cost_per_unit`
   * into a listed price, so with no currency here it had to GUESS one, and the
   * guess was the store's default: a cost of ₹2,634.75 was listed as €2,634.75,
   * about 110×. A number that becomes money must say what it is measured in.
   *
   * ⚠️ null means UNSTATED, not INR. The fallback belongs to the caller
   * (`resolveApprovalCurrency`), which has the design's currency to try next;
   * defaulting here would hide an unstated run behind a plausible answer.
   */
  currency: string | null
  status: string
  quantity: number
  produced_quantity: number | null
  rejected_quantity: number | null
  /**
   * 🔴 `total: null` means NOT KNOWN, never "cost nothing" (#1965). It used to
   * read 0 for a run with no material logged, and `cost_per_unit` was then
   * reported as a finished figure with a whole category missing — a ₹9,085
   * skirt read as ₹5,285 and would have been listed 42% under cost.
   *
   * `expected` is true when the run's own record says material went into it
   * (a bill of materials in its snapshot, or material logs with no price).
   */
  material: {
    total: number | null
    items: any[]
    expected: boolean
    /** Material lines logged without a unit cost — counted, not priced. */
    unpriced_lines: number
  }
  energy: { total: number; breakdown: any[] }
  labor: {
    total: number
    total_hours: number
    rate_per_hour: number | null
    /** Which rate priced labour logged without a unit cost (#1975). */
    rate_name: string | null
    rate_region: string | null
  }
  partner: {
    estimate: number | null
    cost_type: string
    total: number | null
    /** Pieces a per-unit rate was multiplied by (null for a fixed total). */
    quantity: number | null
    /** "made" once the run records what it made, "ordered" until then. */
    quantity_basis: "made" | "ordered" | null
  }
  /** The sum of what IS known. Read `unknown` before treating it as whole. */
  grand_total: number | null
  /**
   * null when nothing is known, AND when material is expected but unpriced:
   * approval turns this into a listed price, so a figure with a known hole in
   * it must not be offered as the cost of a piece. `known_cost_per_unit` keeps
   * the partial figure for display.
   */
  cost_per_unit: number | null
  known_cost_per_unit: number | null
  /** Cost categories with no figure behind them, e.g. `["material"]`. */
  unknown: Array<"material">
  total_consumption_logs: number
}

type CostLog = {
  id?: string
  inventory_item_id?: string | null
  consumption_type?: string | null
  quantity?: number | string | null
  unit_cost?: number | string | null
  unit_of_measure?: string | null
  notes?: string | null
  location_id?: string | null
}

const MATERIAL_TYPES = ["sample", "production", "wastage"]
const ENERGY_TYPES = ["energy_electricity", "energy_water", "energy_gas"]

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const priced = (v: unknown): number | null => {
  if (v == null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * PURE. The rollup itself, given the run, its logs, the active rates and the
 * region each log's location sits in. No reads, so every rule is unit-tested.
 */
export function summarizeRunCost(input: {
  run: Record<string, any>
  logs: CostLog[]
  rates: EnergyRateLike[]
  /** location id → region (the stock location's state / province). */
  regionByLocation?: Map<string, string | null>
  /**
   * inventory item id → its raw material's current unit cost. Prices a
   * material line logged WITHOUT a unit cost (a maker reporting what they used
   * rarely knows our price), the way a rate prices unpriced labour.
   */
  materialCostByItem?: Map<string, number>
  at?: Date
}): Omit<RunCostSummary, "production_run_id"> {
  const { run } = input
  const logs = input.logs || []
  const regions = input.regionByLocation ?? new Map<string, string | null>()

  const picks = new Map<string, Map<string, PickedRate>>()
  const ratesFor = (log: CostLog): Map<string, PickedRate> => {
    const region = (log.location_id && regions.get(log.location_id)) || null
    const key = String(region ?? "")
    let m = picks.get(key)
    if (!m) {
      m = pickEnergyRates(input.rates, { region, at: input.at })
      picks.set(key, m)
    }
    return m
  }
  const defaults = pickEnergyRates(input.rates, { at: input.at })

  const materialLogs = logs.filter((l) => MATERIAL_TYPES.includes(String(l.consumption_type)))
  const energyLogs = logs.filter((l) => ENERGY_TYPES.includes(String(l.consumption_type)))
  const laborLogs = logs.filter((l) => l.consumption_type === "labor")

  // ── Material ────────────────────────────────────────────────────────────
  let materialSum = 0
  let pricedLines = 0
  const materialItems = materialLogs.map((log) => {
    const own = priced(log.unit_cost)
    const listed =
      own == null && log.inventory_item_id
        ? input.materialCostByItem?.get(log.inventory_item_id) ?? null
        : null
    const unit = own ?? (listed != null && listed > 0 ? listed : null)
    const lineTotal = unit != null ? num(log.quantity) * unit : null
    if (lineTotal != null) {
      materialSum += lineTotal
      pricedLines += 1
    }
    return {
      consumption_log_id: log.id,
      inventory_item_id: log.inventory_item_id,
      consumption_type: log.consumption_type,
      quantity: log.quantity,
      unit_cost: unit,
      /** "log" = stated on the line, "raw_material" = the material's own cost. */
      cost_source: own != null ? "log" : unit != null ? "raw_material" : "none",
      unit_of_measure: log.unit_of_measure,
      line_total: lineTotal,
      notes: log.notes,
    }
  })
  const unpricedLines = materialLogs.length - pricedLines
  const bom = Array.isArray(run?.snapshot?.inventory_links)
    ? run.snapshot.inventory_links
    : []
  const materialExpected = bom.length > 0 || materialLogs.length > 0
  // Known only when every logged line is priced — by the line itself or by
  // its material's own cost. One unpriced line makes the sum a floor.
  const materialTotal: number | null =
    pricedLines > 0 && unpricedLines === 0 ? materialSum : null

  // ── Energy ──────────────────────────────────────────────────────────────
  let energyTotal = 0
  const byType = new Map<string, CostLog[]>()
  for (const log of energyLogs) {
    const type = String(log.consumption_type)
    if (!byType.has(type)) byType.set(type, [])
    byType.get(type)!.push(log)
  }
  const energySummary: any[] = []
  for (const [energyType, typeLogs] of byType) {
    let typeCost: number | null = null
    const used = new Map<string, PickedRate>()
    for (const log of typeLogs) {
      const own = priced(log.unit_cost)
      let unit = own
      if (unit == null) {
        const rate = ratesFor(log).get(energyType)
        if (rate) {
          unit = rate.rate_per_unit
          used.set(String(rate.id ?? rate.name), rate)
        }
      }
      if (unit != null) typeCost = (typeCost ?? 0) + num(log.quantity) * unit
    }
    if (typeCost != null) energyTotal += typeCost
    const fallback = defaults.get(energyType) ?? null
    const single = used.size === 1 ? [...used.values()][0] : null
    energySummary.push({
      energy_type: energyType,
      total_quantity: typeLogs.reduce((s, l) => s + num(l.quantity), 0),
      unit_of_measure: typeLogs[0]?.unit_of_measure || "Other",
      // One rate ⇒ that rate. Several regions ⇒ null, and `rates_used` lists them.
      rate_per_unit:
        used.size > 1 ? null : (single ?? fallback)?.rate_per_unit ?? null,
      rates_used: [...used.values()].map((r) => ({
        id: r.id,
        name: r.name,
        region: r.region,
        rate_per_unit: r.rate_per_unit,
      })),
      total_cost: typeCost,
    })
  }

  // ── Labour ──────────────────────────────────────────────────────────────
  let laborTotal = 0
  const laborUsed = new Map<string, PickedRate>()
  for (const log of laborLogs) {
    let unit = priced(log.unit_cost)
    if (unit == null) {
      const rate = ratesFor(log).get("labor")
      if (rate) {
        unit = rate.rate_per_unit
        laborUsed.set(String(rate.id ?? rate.name), rate)
      }
    }
    if (unit != null) laborTotal += num(log.quantity) * unit
  }
  const laborShown =
    laborUsed.size === 1
      ? [...laborUsed.values()][0]
      : laborUsed.size === 0
        ? defaults.get("labor") ?? null
        : null
  const totalLaborHours = laborLogs.reduce((s, l) => s + num(l.quantity), 0)

  // ── Partner estimate ────────────────────────────────────────────────────
  const partnerCost = run.partner_cost_estimate
    ? Number(run.partner_cost_estimate)
    : null
  const costType = run.cost_type || "total"
  const basis = partnerPieceBasis(run)
  let partnerTotal: number | null = null
  if (partnerCost != null) {
    partnerTotal = costType === "per_unit" ? partnerCost * basis.pieces : partnerCost
  }

  const knownCosts = [materialTotal, energyTotal, laborTotal, partnerTotal].filter(
    (c): c is number => c != null && c > 0
  )
  const grandTotal =
    knownCosts.length > 0 ? knownCosts.reduce((a, b) => a + b, 0) : null
  const producedQty = run.produced_quantity || run.quantity || 1
  const knownPerUnit = grandTotal != null ? grandTotal / producedQty : null

  const unknown: Array<"material"> = materialTotal == null ? ["material"] : []
  // Material we KNOW went in but cannot price ⇒ no per-piece cost to offer.
  const costPerUnit =
    materialTotal == null && materialExpected ? null : knownPerUnit

  return {
    design_id: run.design_id,
    /*
     * Trimmed and lowercased, and `""` collapses to null — '' is falsy but is
     * not null, and an empty currency code reads as a stated one to any caller
     * that only checks for null.
     */
    currency: String(run.cost_currency ?? "").trim().toLowerCase() || null,
    status: run.status,
    quantity: run.quantity,
    produced_quantity: run.produced_quantity ?? null,
    rejected_quantity: run.rejected_quantity ?? null,
    material: {
      total: materialTotal,
      items: materialItems,
      expected: materialExpected,
      unpriced_lines: unpricedLines,
    },
    energy: { total: energyTotal, breakdown: energySummary },
    labor: {
      total: laborTotal,
      total_hours: totalLaborHours,
      rate_per_hour: laborShown?.rate_per_unit ?? null,
      rate_name: laborShown?.name ?? null,
      rate_region: laborShown?.region ?? null,
    },
    partner: {
      estimate: partnerCost,
      cost_type: costType,
      total: partnerTotal,
      quantity: costType === "per_unit" ? basis.pieces : null,
      quantity_basis: costType === "per_unit" ? basis.basis : null,
    },
    grand_total: grandTotal,
    cost_per_unit: costPerUnit,
    known_cost_per_unit: knownPerUnit,
    unknown,
    total_consumption_logs: logs.length,
  }
}

/**
 * The region each stock location sits in — its address's state / province.
 * A location we cannot read simply has no region, and its logs take the
 * default rate; a failed lookup must never fail the costing.
 */
export async function resolveLocationRegions(
  container: MedusaContainer,
  locationIds: Array<string | null | undefined>
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const ids = [...new Set(locationIds.filter((x): x is string => !!x))]
  if (!ids.length) return out
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data } = await query.graph({
      entity: "stock_location",
      filters: { id: ids },
      fields: ["id", "address.province"],
    })
    for (const row of data || []) {
      const province = String(row?.address?.province ?? "").trim()
      out.set(row.id, province || null)
    }
  } catch {
    // no regions ⇒ default rates
  }
  return out
}



/**
 * The pieces a PER-UNIT partner rate is multiplied by (founder 2026-12-28):
 * what was MADE, never above what was ordered — the same rule the payout uses
 * (#3095/#3098). Until the run records what it made, the ordered quantity
 * stands in, and the summary says so (`quantity_basis: "ordered"`).
 *
 * 🔴 It used to be rate × ORDERED: 10 ordered × ₹1,200 = ₹12,000 on a run that
 * made 8, and `cost_per_unit` (₹12,000 ÷ 8 = ₹1,500) then priced the product
 * 25% high at approval. Now ₹9,600 and ₹1,200.
 */
export function partnerPieceBasis(run: {
  quantity?: number | string | null
  produced_quantity?: number | string | null
}): { pieces: number; basis: "made" | "ordered" } {
  const ordered = Number(run?.quantity)
  const hasOrdered = Number.isFinite(ordered) && ordered > 0
  const produced = run?.produced_quantity == null ? NaN : Number(run.produced_quantity)
  if (Number.isFinite(produced) && produced >= 0) {
    return { pieces: hasOrdered ? Math.min(produced, ordered) : produced, basis: "made" }
  }
  return { pieces: hasOrdered ? ordered : 1, basis: "ordered" }
}

/**
 * The current unit cost of the raw material behind each inventory item. An
 * item with no raw material, or one with no cost, is simply absent.
 */
export async function resolveMaterialUnitCosts(
  container: MedusaContainer,
  inventoryItemIds: Array<string | null | undefined>
): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const ids = [...new Set(inventoryItemIds.filter((x): x is string => !!x))]
  if (!ids.length) return out
  try {
    const query = container.resolve(ContainerRegistrationKeys.QUERY) as any
    const { data } = await query.graph({
      entity: "inventory_item_raw_materials",
      filters: { inventory_item_id: ids },
      fields: ["inventory_item_id", "raw_materials.unit_cost"],
    })
    for (const row of data || []) {
      const cost = Number(row?.raw_materials?.unit_cost)
      if (row?.inventory_item_id && Number.isFinite(cost) && cost > 0) {
        out.set(row.inventory_item_id, cost)
      }
    }
  } catch {
    // no listed costs ⇒ unpriced lines stay unknown
  }
  return out
}

export async function computeRunCostSummary(
  container: MedusaContainer,
  runId: string
): Promise<RunCostSummary> {
  const productionRunService: ProductionRunService =
    container.resolve(PRODUCTION_RUNS_MODULE)
  const consumptionLogService: ConsumptionLogService =
    container.resolve(CONSUMPTION_LOG_MODULE)
  const energyRateService: EnergyRateService =
    container.resolve(ENERGY_RATES_MODULE)

  const run = await productionRunService
    .retrieveProductionRun(runId)
    .catch(() => null)
  if (!run) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Production run ${runId} not found`
    )
  }

  const [logs] = await consumptionLogService.listAndCountConsumptionLogs(
    { production_run_id: runId },
    { take: null }
  )
  const [activeRates] = await energyRateService.listAndCountEnergyRates(
    { is_active: true },
    { take: null }
  )
  const regionByLocation = await resolveLocationRegions(
    container,
    (logs as any[]).map((l) => l.location_id)
  )

  const materialCostByItem = await resolveMaterialUnitCosts(
    container,
    (logs as any[])
      .filter(
        (l) =>
          MATERIAL_TYPES.includes(String(l.consumption_type)) && l.unit_cost == null
      )
      .map((l) => l.inventory_item_id)
  )

  return {
    production_run_id: runId,
    ...summarizeRunCost({
      run: run as any,
      logs: logs as any[],
      rates: activeRates as any[],
      regionByLocation,
      materialCostByItem,
    }),
  }
}
