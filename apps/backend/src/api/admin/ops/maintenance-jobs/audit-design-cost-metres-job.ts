import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { z } from "zod"

import DesignInventoryLink from "../../../../links/design-inventory-link"
import { CONSUMPTION_LOG_MODULE } from "../../../../modules/consumption_log"
import { loadCostConfig } from "../../../../modules/platform-cost-config/read-config"
import { PRODUCTION_RUNS_MODULE } from "../../../../modules/production_runs"
import { type PerPieceDoubt, piecesOfRun, usedPerPiece } from "../../../../workflows/consumption-logs/lib/metres-per-piece"
import { computeCostBreakdown, estimateDesignCostWorkflow } from "../../../../workflows/designs/estimate-design-cost"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

const ID = "audit-design-cost-metres"

const paramsSchema = z.object({ design_id: z.string().trim().min(1).optional() })

const LOOK: Record<PerPieceDoubt, string> = {
  below_planned: "the run comes to less for one piece than was planned, so nothing is changed",
  basis_unknown: "a log does not say what it measures, or for how many pieces, so nothing is changed",
  no_plan: "no planned amount to compare with",
}

/**
 * Designs whose estimated price took a whole run's metres as one piece's: the
 * price then, the price now, and the logs a person should look at. Reads only.
 */
export const auditDesignCostMetresJob: MaintenanceJob = {
  id: ID,
  label: "Find designs priced on a whole run's metres",
  description:
    "A design's estimated price took the metres logged for a whole run as the metres for ONE piece. Lists each design where that changes something: metres and estimated price before and now, and which logs are doubtful (they do not say what they measure, or a run's total is less than was planned for one piece). REPORTS ONLY AND CHANGES NOTHING, even with dry_run=false. Also lists designs whose saved price came from a sample run of more than one piece, which may be for all of them. Saved prices stay as they are.",
  params: [{ name: "design_id", type: "string", required: false, description: "Only this design (default: all with committed logs)" }],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params)
    if (!parsed.success) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, parsed.error.issues.map((i) => i.message).join("; "))
    }
    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const only = parsed.data.design_id
    const logs: any[] = (
      await (container.resolve(CONSUMPTION_LOG_MODULE) as any).listConsumptionLogs(
        { is_committed: true, ...(only ? { design_id: only } : {}) },
        { take: null }
      )
    ).filter((l: any) => l.design_id && l.inventory_item_id && Number(l.quantity) > 0)
    const runIds = [...new Set(logs.map((l) => l.production_run_id).filter(Boolean))]
    const runs: any[] = runIds.length
      ? await (container.resolve(PRODUCTION_RUNS_MODULE) as any).listProductionRuns({ id: runIds }, { take: null })
      : []
    const runById = new Map<string, any>(runs.map((r) => [r.id, r]))
    const designIds = [...new Set(logs.map((l) => l.design_id))] as string[]
    const read = async (args: any): Promise<any[]> => (designIds.length ? (await query.graph(args)).data ?? [] : [])
    const [links, designs, config] = await Promise.all([
      read({
        entity: DesignInventoryLink.entryPoint,
        fields: ["design_id", "inventory_item_id", "planned_quantity"],
        filters: { design_id: designIds },
      }),
      read({ entity: "design", fields: ["id", "name", "estimated_cost", "cost_breakdown"], filters: { id: designIds } }),
      loadCostConfig(container as any),
    ])

    const changes: MaintenanceChange[] = []
    let doubtful = 0
    for (const design of designs) {
      // Kept from a sample run before its cost was divided by its pieces; new ones say `pieces`.
      const kept = design.cost_breakdown
      const sampleOf = kept?.source === "sample_consumption" && !kept.pieces ? piecesOfRun(runById.get(kept.production_run_id)) : 0
      if (sampleOf > 1) {
        changes.push({
          entity: "design",
          id: design.id,
          field: "estimated_cost",
          before: design.estimated_cost,
          after: null,
          note: `${design.name}: the saved price comes from a sample run of ${sampleOf} pieces and may be for all of them (run ${kept.production_run_id}). Set it by hand. Not changed.`,
        })
        continue
      }
      // Kept since then: for one piece already, and nothing in it was guessed.
      if (kept?.source === "sample_consumption" && kept.pieces && !kept.unsure) continue
      const own = logs.filter((l) => l.design_id === design.id)
      const planned: Record<string, number> = {}
      for (const l of links) {
        if (l.design_id === design.id && Number(l.planned_quantity) > 0) planned[l.inventory_item_id] = Number(l.planned_quantity)
      }
      const before = new Map<string, number>()
      for (const l of own) before.set(l.inventory_item_id, (before.get(l.inventory_item_id) ?? 0) + Number(l.quantity))
      const rows = [...usedPerPiece(own, runById, planned)].filter(
        ([id, piece]) => piece.doubt || Math.abs(piece.quantity - before.get(id)!) > 1e-6
      )
      if (!rows.length) continue
      doubtful += rows.filter(([, piece]) => piece.doubt).length

      const what = rows
        .map(([itemId, piece]) => {
          const detail = own
            .filter((l) => l.inventory_item_id === itemId)
            .map((l) => {
              const on = l.production_run_id ? `run of ${piecesOfRun(runById.get(l.production_run_id)) || "?"}` : "no run"
              return `${l.id}: ${Number(l.quantity)} ${l.quantity_basis ?? "basis not said"}, ${on}`
            })
            .join("; ")
          const look = piece.doubt ? ` LOOK: ${LOOK[piece.doubt]}${piece.divided ? ` (${piece.divided} for one piece, planned ${planned[itemId]})` : ""}.${planned[itemId] === 1 ? " The plan of 1 may be a default." : ""}` : ""
          const kept = Math.abs(piece.quantity - before.get(itemId)!) < 1e-6
          return `${itemId}: ${kept ? `stays ${piece.quantity}` : `${before.get(itemId)} → ${piece.quantity}`} for one piece (${detail}).${look}`
        })
        .join(" ")
      const { result, errors } = await estimateDesignCostWorkflow(container as any).run({
        input: { design_id: design.id },
        throwOnError: false,
      })
      const failed = !!errors?.length
      changes.push({
        entity: "design",
        id: design.id,
        field: "estimated_price",
        before: failed ? null : priceBefore(result, before, design, config.production_overhead_percent ?? undefined),
        after: failed ? null : result.total_estimated,
        note: `${design.name}: saved price ${design.estimated_cost ?? "none"}${failed ? ", could not be priced" : ""}. ${what} Not changed.`,
      })
    }

    return {
      job_id: ID,
      dry_run,
      applied: false,
      summary: `Reports only. ${changes.length} of ${designs.length} design(s) with committed logs; ${doubtful} material(s) need a look.`,
      changes,
    }
  },
}

/** The same sum with the metres as they used to be added up. A price kept from a sample run did not use them. */
function priceBefore(result: any, before: Map<string, number>, design: any, overhead?: number): number | null {
  const source = result.breakdown.production_cost_source
  if (source === "sample_consumption") return result.total_estimated
  return computeCostBreakdown({
    designId: design.id,
    adminEstimate: design.estimated_cost ? Number(design.estimated_cost) : null,
    materials: result.breakdown.materials.map((m: any) =>
      before.has(m.inventory_item_id) ? { ...m, quantity: before.get(m.inventory_item_id)! } : m
    ),
    hasExactMaterialCosts: false,
    similarDesigns: result.similar_designs ?? [],
    actualProductionCost: source === "actual_run" || source === "sample_run" ? result.production_cost : null,
    actualProductionCostFromSample: source === "sample_run",
    productionOverheadPercent: overhead,
  }).total_estimated
}
