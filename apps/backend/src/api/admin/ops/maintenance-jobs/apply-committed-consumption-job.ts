import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { z } from "@medusajs/framework/zod"
import type { MedusaContainer } from "@medusajs/framework/types"
import { updateInventoryLevelsWorkflow } from "@medusajs/medusa/core-flows"

import { CONSUMPTION_LOG_MODULE } from "../../../../modules/consumption_log"
import { PRODUCTION_RUNS_MODULE } from "../../../../modules/production_runs"
import {
  isProvenanceRun,
  leafRuns,
} from "../../../../workflows/consumption-logs/lib/reconcile-production-consumption"
import { DESIGN_MODULE } from "../../../../modules/designs"
import {
  APPLIED_AT_KEY,
  APPLIED_LOCATION_KEY,
  levelKey,
  planConsumptionApplication,
  resolveBrandLocationId,
  resolveCoreLocationIds,
  resolveLocationsFromLevels,
  type ConsumptionApplyLog,
} from "../../../../workflows/consumption-logs/lib/apply-to-inventory"
import { readRunAllocation } from "../../../../lib/production-run-allocation"
import {
  mergeIssuedKeys,
  readTransferredMaterialKeysByRun,
} from "../../../../workflows/consumption-logs/lib/transferred-material"
import { drawDownJytMaterialHolds, readJytMaterialKeysByRun } from "../../../../lib/jyt-materials"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * Data Plumbing — apply committed material consumption to our own inventory.
 *
 * 63 committed consumption logs on prod moved zero stock, because committing is
 * accounting-only by design (partners report burn on fabric we never owned).
 * That boundary is right for partner-held material and wrong for material
 * issued from our own warehouse. This job settles the backlog for the latter.
 *
 * Every deduction is gated on a location WE hold the material at, so
 * partner-held consumption is skipped rather than guessed at. The one
 * exception is consignment (#2111): material we bought and had delivered to a
 * partner's bench is ours while it stands there, and the run's own material
 * allocation is what says so.
 *
 * Which location that is comes from the MATERIAL, not from the design: an
 * inventory item stocked in exactly one place was drawn from that place. The
 * design↔inventory link's `location_id` ("Preferred location") still wins when
 * an operator has set one, and the brand default catches whatever neither can
 * place. Deriving it from stock is also what carries the ownership boundary —
 * material with no stock anywhere is material we do not hold.
 *
 * Re-running is safe: an applied log is stamped with
 * `metadata.inventory_applied_at` and skipped thereafter.
 *
 * Dry-run (default) previews every decision, including the skips and why.
 */

const paramsSchema = z.object({
  design_id: z.string().min(1).optional(),
  design_ids: z.array(z.string().min(1)).optional(),
  /** Only these logs — how the commit subscriber applies exactly what it committed (#2406). */
  log_ids: z.array(z.string().min(1)).optional(),
  /** Override the resolved brand location (escape hatch for a second warehouse). */
  location_id: z.string().min(1).optional(),
  limit: z.number().int().positive().optional(),
  /** Skip (don't stamp) any log whose shortfall would exceed this. */
  max_shortfall: z.number().nonnegative().optional(),
  /**
   * Treat each log's quantity as a PER-PIECE rate and multiply by the finished
   * pieces of the design's real production runs. Default true.
   */
  /** Basis to assume for legacy logs whose quantity_basis is null. */
  assume_basis: z.enum(["total", "per_piece"]).optional(),
})

export const applyCommittedConsumptionJob: MaintenanceJob = {
  id: "apply-committed-consumption-to-inventory",
  label: "Apply committed consumption to inventory (our own stock only)",
  description:
    "Deduct committed material consumption from OUR stock — the movement that committing a consumption log has never performed. Each log deducts from wherever that material is actually stocked (a design's Preferred location overrides it, the brand default catches the rest); material stocked nowhere is partner-held and skipped, never guessed. Material we ISSUED to a partner's location (named in that run's allocation) is ours and does deduct there — consignment (#2111). Labour/energy logs (Hour, kWh — no inventory_item_id) are skipped. Also writes consumed_quantity/consumed_at on the design↔inventory link, which the admin UI renders but nothing has ever written. Idempotent via metadata.inventory_applied_at. Dry-run previews every decision including skips.",
  params: [
    {
      name: "design_id",
      type: "string",
      required: false,
      description: "Only this design's logs (start here — verify one before sweeping)",
    },
    {
      name: "design_ids",
      type: "string",
      required: false,
      description: "Only these designs' logs (array of design ids)",
    },
    {
      name: "log_ids",
      type: "string",
      required: false,
      description:
        "Only these consumption logs (array of log ids). Committing a log applies it automatically through this filter (#2406).",
    },
    {
      name: "location_id",
      type: "string",
      required: false,
      description:
        "Force every deduction to this location, overriding both each design's Preferred location and the brand default. Use when the brand store cannot be resolved automatically.",
    },
    {
      name: "limit",
      type: "number",
      required: false,
      description: "Cap the number of logs considered (applied after ordering)",
    },
    {
      name: "max_shortfall",
      type: "number",
      required: false,
      description:
        "Refuse any deduction short by more than this — the log is skipped, not stamped. Use 0 to apply only logs fully covered by stock on hand.",
    },
    {
      name: "assume_basis",
      type: "string",
      required: false,
      description:
        "total | per_piece — how to read logs written before the form recorded a basis. Omit and those logs are skipped rather than guessed.",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = paramsSchema.safeParse(params)
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }
    const { design_id, design_ids, log_ids, location_id, limit, max_shortfall } =
      parsed.data
    const assumeBasis = parsed.data.assume_basis

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const consumptionService: any = container.resolve(CONSUMPTION_LOG_MODULE)

    // Which locations are ours. An explicit location_id param is the operator
    // asserting one, so it stands in for the whole set.
    //
    // `brandLocationId` is only the LAST-RESORT fallback for a log nothing else
    // could place. Once ownership is recorded it is no longer the point of the
    // job, and `resolveBrandLocationId` throws whenever two stores look like
    // the brand (prod, today) — so a failure to determine it must not take the
    // whole run down. Empty string means "unresolved", which is never core, so
    // such logs skip with a reason instead of landing somewhere arbitrary.
    let coreLocationIds: Set<string>
    let seeded: boolean
    let brandLocationId: string

    if (location_id) {
      coreLocationIds = new Set([location_id])
      seeded = true
      brandLocationId = location_id
    } else {
      const resolved = await resolveCoreLocationIds(container)
      coreLocationIds = resolved.coreLocationIds
      seeded = resolved.seeded
      brandLocationId = resolved.seeded
        ? await resolveBrandLocationId(container).catch(() => "")
        : (Array.from(resolved.coreLocationIds)[0] ?? "")
    }

    const designFilter = design_ids?.length
      ? design_ids
      : design_id
        ? [design_id]
        : null

    const filters: Record<string, any> = { is_committed: true }
    if (designFilter) {
      filters.design_id = designFilter
    }
    if (log_ids?.length) {
      filters.id = log_ids
    }
    const [rawLogs] = await consumptionService.listAndCountConsumptionLogs(
      filters,
      { take: null }
    )

    const logs: ConsumptionApplyLog[] = ((rawLogs || []) as any[]).map((l) => ({
      id: l.id,
      design_id: l.design_id ?? null,
      production_run_id: l.production_run_id ?? null,
      quantity_basis: l.quantity_basis ?? null,
      inventory_item_id: l.inventory_item_id ?? null,
      quantity: l.quantity ?? null,
      is_committed: Boolean(l.is_committed),
      location_id: l.location_id ?? null,
      // The idempotency guard. Projected explicitly because a field the query
      // never fetched reads as `undefined`, which `appliedAt` would resolve to
      // "never applied" — and the deduction would run a second time.
      inventory_applied_at: l.inventory_applied_at ?? null,
      metadata: l.metadata ?? null,
    }))
    const considered = [...logs]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .slice(0, limit ?? logs.length)

    const itemIds = Array.from(
      new Set(considered.map((l) => l.inventory_item_id).filter(Boolean))
    ) as string[]

    // EVERY level for these items, at every location — not just the brand's.
    // Where a material sits is what decides the deduction, so the levels have
    // to be read before the location is known rather than after.
    let allLevels: any[] = []
    if (itemIds.length) {
      const { data } = await query.graph({
        entity: "inventory_level",
        fields: ["id", "inventory_item_id", "location_id", "stocked_quantity"],
        filters: { inventory_item_id: itemIds },
      })
      allLevels = (data || []) as any[]
    }

    // CONSIGNMENT (#2111) — material we procured and had delivered to a
    // partner's bench. It is ours the whole time it stands there, so it has to
    // come off our books when it becomes a garment, even though the building is
    // not ours. The run's own material allocation is what says we issued it:
    // written by us at approval, and something a partner cannot forge.
    // So is a delivered material transfer into the run's partner location —
    // see `readTransferredMaterialKeysByRun`.
    let issuedLocationKeysByRun: Record<string, Set<string>> = {}
    {
      const runIds = Array.from(
        new Set(considered.map((l) => l.production_run_id).filter(Boolean))
      ) as string[]
      for (const runId of runIds) {
        const allocation = await readRunAllocation(container, runId)
        const keys = new Set<string>()
        for (const row of allocation) {
          // A row with no location names an item but not where it went, so it
          // cannot license a deduction anywhere. Left out rather than assumed.
          if (row.inventory_item_id && row.location_id) {
            keys.add(levelKey(row.inventory_item_id, row.location_id))
          }
        }
        if (keys.size) {
          issuedLocationKeysByRun[runId] = keys
        }
      }
      issuedLocationKeysByRun = mergeIssuedKeys(
        issuedLocationKeysByRun,
        await readTransferredMaterialKeysByRun(container, runIds, itemIds)
      )
      // #2990 — JYT fabric bought straight into the maker's warehouse and
      // billed to a producer: a paid bill line for the run's design at the
      // run's partner's warehouse says it is that run's cloth to cut.
      issuedLocationKeysByRun = mergeIssuedKeys(
        issuedLocationKeysByRun,
        await readJytMaterialKeysByRun(container, runIds, itemIds)
      )
    }

    // Where each log draws from, most specific first:
    //   explicit param  >  design's Preferred location  >  where the material is
    //   >  brand default
    // The param is the operator's escape hatch and overrides everything.
    const locationByLog = location_id
      ? {}
      : await resolveLocationByLog(
          query,
          considered,
          allLevels,
          coreLocationIds,
          issuedLocationKeysByRun
        )

    const brandLevels: Record<string, number> = {}
    const levelsAtLocation: Record<string, number> = {}
    const levelIdByKey: Record<string, string> = {}
    for (const lv of allLevels) {
      const key = levelKey(lv.inventory_item_id, lv.location_id)
      const stocked = Number(lv.stocked_quantity ?? 0)
      levelIdByKey[key] = lv.id
      if (lv.location_id === brandLocationId) {
        brandLevels[lv.inventory_item_id] = stocked
      } else {
        levelsAtLocation[key] = stocked
      }
    }

    // A logged quantity is a PER-PIECE rate, so it has to be multiplied by what
    // the design actually finished. Pieces come from the log's own run when it
    // has one, else from the design's completed leaf runs — with provenance runs
    // excluded, since those shipped from stock and consumed nothing.
    let piecesByLog: Record<string, number> | undefined
    {
      const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
      const designIds = Array.from(
        new Set(considered.map((l) => l.design_id).filter(Boolean))
      ) as string[]
      const [rawRuns] = designIds.length
        ? await runService.listAndCountProductionRuns(
            { design_id: designIds },
            { take: null }
          )
        : [[]]
      const completed = leafRuns((rawRuns || []) as any[]).filter(
        (r: any) => r.status === "completed" && !isProvenanceRun(r)
      )
      const byDesign: Record<string, number> = {}
      const byRun: Record<string, number> = {}
      for (const r of completed as any[]) {
        const q = Number(r.produced_quantity ?? r.quantity ?? 0) || 0
        byRun[r.id] = q
        if (r.design_id) {
          byDesign[r.design_id] = (byDesign[r.design_id] ?? 0) + q
        }
      }
      piecesByLog = {}
      for (const l of considered) {
        const runPieces = l.production_run_id
          ? byRun[l.production_run_id]
          : undefined
        piecesByLog[l.id] =
          runPieces ?? (l.design_id ? byDesign[l.design_id] ?? 0 : 0)
      }
    }

    const decisions = planConsumptionApplication({
      brandLocationId,
      logs: considered,
      brandLevels,
      locationByLog,
      levelsAtLocation,
      coreLocationIds,
      issuedLocationKeysByRun,
      maxShortfall: max_shortfall,
      piecesByLog,
      assumeBasisWhenUnknown: assumeBasis,
    })
    const applies = decisions.filter((d) => d.action === "apply") as Extract<
      (typeof decisions)[number],
      { action: "apply" }
    >[]

    const changes: MaintenanceChange[] = applies.map((d) => ({
      entity: "inventory_level",
      id: levelKey(d.inventory_item_id, d.location_id),
      field: `stocked_quantity (log ${d.log_id}${
        d.pieces != null ? `, ${d.per_piece}/pc × ${d.pieces} pcs` : ""
      })`,
      before: d.before,
      after: d.after,
    }))

    if (!dry_run && applies.length > 0) {
      const logById = new Map(considered.map((l) => [l.id, l]))
      const appliedAt = new Date().toISOString()

      // Final level per item — several logs may draw down one item, and the
      // planner already carried the balance forward across them, so only the
      // last decision's `after` is written.
      //
      // Deliberately the ABSOLUTE setter rather than the module's relative
      // `adjustInventory(item, location, -qty)`: the planner has already
      // floored at 0 and reported any shortfall, and a relative delta would
      // drive the level negative instead. This also matches how every other
      // level change in the repo is made (cancel-inventory-order,
      // partner-complete-inventory-order), so it inherits the workflow's
      // compensation rather than being a bare service write.
      const finalByLevel = new Map<
        string,
        { inventory_item_id: string; location_id: string; stocked: number }
      >()
      for (const d of applies) {
        finalByLevel.set(levelKey(d.inventory_item_id, d.location_id), {
          inventory_item_id: d.inventory_item_id,
          location_id: d.location_id,
          stocked: d.after,
        })
      }
      // `inventory_item_id` + `location_id` are REQUIRED, not decoration:
      // `updateInventoryLevels_` ignores `id` entirely and re-resolves the level
      // from the item/location pair. Passing the level id alone made it look up
      // `(undefined, undefined)` and die with `Item undefined is not stocked at
      // location undefined` — which is what the first prod apply hit. The step's
      // compensation reads the same two fields, so omitting them also left the
      // rollback with nothing to restore. Matches how cancel-inventory-order and
      // partner-complete-inventory-order already shape their updates.
      const updates = Array.from(finalByLevel, ([key, lvl]) => ({
        id: levelIdByKey[key],
        inventory_item_id: lvl.inventory_item_id,
        location_id: lvl.location_id,
        stocked_quantity: lvl.stocked,
      }))
      await updateInventoryLevelsWorkflow(container as any).run({
        input: { updates: updates as any },
      })

      for (const d of applies) {
        const existing = logById.get(d.log_id)
        await consumptionService.updateConsumptionLogs({
          id: d.log_id,
          // The columns are now the authority — readers check them first.
          inventory_applied_at: appliedAt,
          inventory_applied_location_id: d.location_id,
          // What actually came off (the planner floors at 0), not what was
          // logged. A loan's leftover is computed from this.
          inventory_applied_quantity: Math.max(0, Number(d.before) - Number(d.after)),
          /**
           * 🔴 The legacy metadata keys are STILL written, deliberately.
           *
           * A code rollback that left the migration in place would put us back
           * on a reader that only knows the metadata key. A log applied in the
           * meantime would then look unapplied, and the stock would come off a
           * second time. Writing both makes the rollback safe in either
           * direction; the metadata write is retired only once this has been
           * live long enough that rolling back past it is not a scenario.
           */
          metadata: {
            ...(existing?.metadata || {}),
            [APPLIED_AT_KEY]: appliedAt,
            [APPLIED_LOCATION_KEY]: d.location_id,
          },
        })
      }

      await writeConsumedOnDesignLinks(container, query, applies, logById, appliedAt)

      // #2990 — the hold on a producer's JYT fabric shrinks by what was cut.
      await drawDownJytMaterialHolds(
        container,
        applies.map((d) => ({
          production_run_id: logById.get(d.log_id)?.production_run_id ?? null,
          inventory_item_id: d.inventory_item_id,
          location_id: d.location_id,
          quantity: Math.max(0, Number(d.before) - Number(d.after)),
        }))
      )
    }

    const skipReasons = decisions
      .filter((d) => d.action === "skip")
      .reduce<Record<string, number>>((acc, d) => {
        const reason = (d as any).reason.replace(/\(.*\)/, "(…)")
        acc[reason] = (acc[reason] ?? 0) + 1
        return acc
      }, {})
    const shortfalls = applies.filter((d) => d.shortfall)
    const consigned = applies.filter((d) => d.consigned)

    const summary = [
      `${dry_run ? "Would apply" : "Applied"} ${applies.length} of ${considered.length} committed log(s) at ${
        Array.from(new Set(applies.map((d) => d.location_id))).join(", ") ||
        brandLocationId
      }`,
      shortfalls.length
        ? `⚠️ ${shortfalls.length} log(s) wanted more than the level held (floored at 0): ${shortfalls
            .map((d) => `${d.inventory_item_id} short ${d.shortfall}`)
            .join(", ")}`
        : "",
      consigned.length
        ? `${consigned.length} of those came off material we had issued to a partner's location (consignment) — ${Array.from(
            new Set(consigned.map((d) => d.location_id))
          ).join(", ")}`
        : "",
      Object.keys(skipReasons).length
        ? `Skipped: ${Object.entries(skipReasons)
            .map(([r, n]) => `${n}× ${r}`)
            .join("; ")}`
        : "",
      seeded
        ? ""
        : "⚠️ no location ownership recorded yet — fell back to the inferred brand default. Mark your locations core to deduct from more than one warehouse.",
    ]
      .filter(Boolean)
      .join(". ")

    return {
      job_id: applyCommittedConsumptionJob.id,
      dry_run,
      applied: !dry_run && applies.length > 0,
      summary,
      changes,
    }
  },
}

/**
 * Map each log to the location that material is drawn from.
 *
 * Three sources, in order:
 *
 * 1. WHERE WE ISSUED IT (#2111). The run's material allocation naming this item
 *    at a location is the strongest statement available: we chose it, we wrote
 *    it, and it is the record the consignment gate leans on. It has to be first
 *    because `resolveLocationsFromLevels` filters to core locations and would
 *    otherwise place consigned material nowhere at all — the log would then
 *    fall back to the brand default and skip, which is the exact bug this
 *    slice exists to fix.
 * 1b. The LOG's own location, when it is one of ours and the item is stocked
 *    there (#2406) — whoever logged it named the warehouse the cloth left.
 * 2. The design↔inventory link's `location_id` — "Preferred location" in the
 *    admin drawer. An explicit operator statement, so it wins over inference —
 *    but only where the item has a level at all; a preference pointing at a
 *    warehouse that never held the material would only ever skip (#2406).
 * 3. Failing both, WHERE THE MATERIAL ACTUALLY IS: the item's own stock levels
 *    (`resolveLocationsFromLevels`). This is the one that does the work —
 *    every design carrying an unsettled material log on prod has the link's
 *    location null, so relying on it alone would resolve nothing.
 *
 * A log no source can place is omitted, and the planner falls back to the
 * brand default — which is what skips partner-held material, since it has no
 * level there.
 */
async function resolveLocationByLog(
  query: any,
  logs: ConsumptionApplyLog[],
  allLevels: Array<{
    inventory_item_id: string
    location_id: string
    stocked_quantity: number | string | null
  }>,
  coreLocationIds: Set<string>,
  issuedLocationKeysByRun: Record<string, Set<string>> = {}
): Promise<Record<string, string>> {
  /** The location THIS log's run was issued THIS item at, if any. */
  const issuedLocationFor = (l: ConsumptionApplyLog): string | undefined => {
    if (!l.production_run_id || !l.inventory_item_id) {
      return undefined
    }
    const keys = issuedLocationKeysByRun[l.production_run_id]
    if (!keys) {
      return undefined
    }
    // The log's own location first: once transfers count, one item can be
    // issued to the same run at more than one place, and the log is what says
    // which bench the cloth was cut at.
    if (l.location_id && keys.has(levelKey(l.inventory_item_id, l.location_id))) {
      return l.location_id
    }
    const prefix = `${l.inventory_item_id}@`
    for (const key of keys) {
      if (key.startsWith(prefix)) {
        return key.slice(prefix.length)
      }
    }
    return undefined
  }
  const byMaterial = resolveLocationsFromLevels(allLevels, coreLocationIds)
  const levelKeys = new Set(
    allLevels.map((lv) => levelKey(lv.inventory_item_id, lv.location_id))
  )
  /**
   * #2406 — the log's OWN location, when it is one of ours and the material is
   * actually stocked there. An admin logging "15 m off Dharamshala" has said
   * exactly where the cloth came from; a design's Preferred location must not
   * overrule that (it pointed Sharlho's Ivory coats at their own warehouse,
   * which holds none of our tweed, and the deduction silently skipped).
   */
  const ownCoreLocationFor = (l: ConsumptionApplyLog): string | undefined =>
    l.location_id &&
    l.inventory_item_id &&
    coreLocationIds.has(l.location_id) &&
    levelKeys.has(levelKey(l.inventory_item_id, l.location_id))
      ? l.location_id
      : undefined
  /** A Preferred location only counts where the material has a level at all. */
  const stockedAt = (l: ConsumptionApplyLog, loc: string | undefined) =>
    loc && l.inventory_item_id && levelKeys.has(levelKey(l.inventory_item_id, loc))
      ? loc
      : undefined

  const pairs = logs.filter((l) => l.design_id && l.inventory_item_id)
  if (!pairs.length) {
    // Still place logs by their material even with no design attached.
    return Object.fromEntries(
      logs
        .map((l) => [
          l.id,
          issuedLocationFor(l) ??
            ownCoreLocationFor(l) ??
            (l.inventory_item_id ? byMaterial[l.inventory_item_id] : undefined),
        ])
        .filter(([, loc]) => Boolean(loc)) as Array<[string, string]>
    )
  }

  const { data: links } = await query.graph({
    entity: "design_inventory_item",
    fields: ["design_id", "inventory_item_id", "location_id"],
    filters: {
      design_id: Array.from(new Set(pairs.map((l) => l.design_id))),
      inventory_item_id: Array.from(
        new Set(pairs.map((l) => l.inventory_item_id))
      ),
    },
  })

  // Keyed on the PAIR: one design links several materials, each of which may
  // sit in a different warehouse.
  const byPair = new Map<string, string>()
  for (const row of (links || []) as any[]) {
    if (row?.location_id) {
      byPair.set(`${row.design_id}::${row.inventory_item_id}`, row.location_id)
    }
  }

  const out: Record<string, string> = {}
  for (const l of logs) {
    const loc =
      issuedLocationFor(l) ??
      ownCoreLocationFor(l) ??
      stockedAt(l, byPair.get(`${l.design_id}::${l.inventory_item_id}`)) ??
      (l.inventory_item_id ? byMaterial[l.inventory_item_id] : undefined)
    if (loc) {
      out[l.id] = loc
    }
  }
  return out
}

/**
 * Give `consumed_quantity` / `consumed_at` on the design↔inventory link their
 * first writer. The admin design UI renders both, so they have displayed 0
 * forever. Mirrors `updateDesignInventoryLinkStep`'s dismiss+create, preserving
 * every other column.
 */
async function writeConsumedOnDesignLinks(
  container: MedusaContainer,
  query: any,
  applies: Array<{ log_id: string; inventory_item_id: string; quantity: number }>,
  logById: Map<string, ConsumptionApplyLog>,
  appliedAt: string
): Promise<void> {
  const remoteLink: any = container.resolve(ContainerRegistrationKeys.LINK)

  // Sum this run's consumption per (design, item) pair.
  const added = new Map<string, number>()
  for (const d of applies) {
    const designId = logById.get(d.log_id)?.design_id
    if (!designId) {
      continue
    }
    const key = `${designId}::${d.inventory_item_id}`
    added.set(key, (added.get(key) ?? 0) + d.quantity)
  }

  for (const [key, quantity] of added) {
    const [designId, inventoryItemId] = key.split("::")
    try {
      const { data: rows } = await query.graph({
        entity: "design_inventory_item",
        fields: [
          "design_id",
          "inventory_item_id",
          "planned_quantity",
          "consumed_quantity",
          "consumed_at",
          "location_id",
          "in_piece",
          "metadata",
        ],
        filters: { design_id: designId, inventory_item_id: inventoryItemId },
      })
      const existing = (rows || [])[0]
      if (!existing) {
        continue
      }

      const linkDefinition = {
        [DESIGN_MODULE]: { design_id: designId },
        [Modules.INVENTORY]: { inventory_item_id: inventoryItemId },
      }
      await remoteLink.dismiss([linkDefinition])
      await remoteLink.create([
        {
          ...linkDefinition,
          data: {
            planned_quantity: existing.planned_quantity ?? null,
            consumed_quantity:
              Number(existing.consumed_quantity ?? 0) + quantity,
            consumed_at: appliedAt,
            location_id: existing.location_id ?? null,
            in_piece: existing.in_piece ?? null,
            metadata: existing.metadata ?? null,
          },
        },
      ])
    } catch {
      // A missing/!unlinkable pair must not fail the stock correction that
      // already succeeded — the link column is a display mirror.
    }
  }
}
