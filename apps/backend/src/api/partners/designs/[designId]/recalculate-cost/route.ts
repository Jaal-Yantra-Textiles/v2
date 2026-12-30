/**
 * @file Partner design cost re-estimation
 * @description Roadmap #6 Phase 3 — a partner triggers a cost estimate
 * for their OWN design (material + production cost from the linked
 * inventory BOM + order history). Mirrors
 * `POST /admin/designs/:id/recalculate-cost`; persists the richer cost
 * fields back onto the design so `GET .../cost` can read them.
 * @module API/Partners/Designs/RecalculateCost
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  estimateDesignCostWorkflow,
  DEFAULT_PLATFORM_FEE_PERCENT,
  DEFAULT_MATERIAL_COST,
} from "../../../../../workflows/designs/estimate-design-cost"
import { loadCostConfig } from "../../../../../modules/platform-cost-config/read-config"
import { DESIGN_MODULE } from "../../../../../modules/designs"
import { assertPartnerOwnsDesign } from "../../helpers"

/**
 * Optional body: `{ production_cost?: number }` — the partner's own production
 * cost per finished unit. When supplied it overrides the derived estimate (the
 * 30%-of-material fallback), and a JYT platform fee (10% of material) is folded
 * into the total as a `platform_fee` line.
 */
export async function POST(
  req: AuthenticatedMedusaRequest & { params: { designId: string } },
  res: MedusaResponse
) {
  const { designId } = req.params
  await assertPartnerOwnsDesign(req, designId)

  // What the partner typed for their own work stays until they change it: left
  // out = keep it, null = take it off.
  const { data: stored } = await req.scope
    .resolve(ContainerRegistrationKeys.QUERY)
    .graph({ entity: "design", filters: { id: designId }, fields: ["production_cost", "cost_breakdown"] })
  const typed = (stored?.[0] as any)?.cost_breakdown?.production_cost_source === "partner_entered" ? (stored[0] as any).production_cost : null

  // Partner-entered per-unit production cost (optional). Reject anything that
  // isn't a finite, non-negative number so a typo can't poison the estimate.
  const sent = (req.body as any)?.production_cost
  const rawProductionCost = sent === undefined ? typed : sent
  let productionCostOverride: number | undefined
  if (rawProductionCost != null) {
    const parsed = Number(rawProductionCost)
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "production_cost must be a non-negative number"
      )
    }
    productionCostOverride = parsed
  }

  const costConfig = await loadCostConfig(req.scope)

  const { result, errors } = await estimateDesignCostWorkflow(req.scope).run({
    input: {
      design_id: designId,
      production_cost_override: productionCostOverride ?? null,
      /**
       * #1939 — the platform's economic policy, read rather than compiled.
       * This is the ONE caller that opts into these two, so config is read
       * here rather than inside the estimator: reading it there would switch
       * them on for every caller that deliberately passes nothing.
       * The compiled constants remain the fallback for an unconfigured
       * platform, so this is a no-op against the seeded row.
       */
      platform_fee_percent:
        costConfig.platform_fee_percent ?? DEFAULT_PLATFORM_FEE_PERCENT,
      default_material_cost:
        costConfig.default_material_cost ?? DEFAULT_MATERIAL_COST,
    },
  })
  if (errors && errors.length > 0) {
    return res
      .status(400)
      .json({ error: "Failed to estimate cost", details: errors })
  }

  // Persist the estimate so the design carries its latest cost. Mirrors
  // the admin route but stores the fuller breakdown too.
  //
  // 🔴 Unless the estimator found nothing to price from, in which case the
  // stored cost is left exactly as it was. Writing a 0 here would convert an
  // honest "unknown" into a claim that the partner's work is free. #1564
  const foundNothing = result.total_estimated == null

  if (!foundNothing) {
    try {
      const designService = req.scope.resolve(DESIGN_MODULE) as any
      await designService.updateDesigns({
        id: designId,
        estimated_cost: result.total_estimated,
        material_cost: result.material_cost,
        production_cost: result.production_cost,
        cost_breakdown: {
          items: result.breakdown?.materials ?? [],
          production_percent: result.breakdown?.production_percent,
          platform_fee: result.platform_fee,
          platform_fee_percent: result.breakdown?.platform_fee_percent,
          production_cost_source:
            productionCostOverride != null ? "partner_entered" : "estimated",
          confidence: result.confidence,
          calculated_at: new Date().toISOString(),
          source: "partner_recalculate",
        },
      })
    } catch {
      // Non-fatal — the estimate was still computed + returned.
    }
  }

  const assumed = (result.breakdown?.materials ?? []).filter((m) => m.quantity_given === false).map((m) => m.name)
  res.status(200).json({
    cost_estimate: result,
    /** Stated explicitly so a 200 cannot be read as "the design was updated". */
    persisted: !foundNothing,
    message: foundNothing
      ? "No cost could be estimated — this design has no bill of materials and no cost history. The stored cost was left unchanged."
      : `Cost recalculated: ${result.total_estimated} (${result.confidence})${
          assumed.length ? `. How much one piece needs is not given for ${assumed.join(", ")}, so 1 was counted. Add it for a true cost.` : ""
        }`,
  })
}
