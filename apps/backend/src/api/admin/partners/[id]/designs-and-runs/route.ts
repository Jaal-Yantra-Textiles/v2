/**
 * @route GET /admin/partners/:id/designs-and-runs
 *
 * One partner's designs and production runs grouped by design, with ordered /
 * made / open quantities per design and in total — see ./fold.ts.
 */
import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import DesignPartnersLink from "../../../../../links/design-partners-link"
import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import { foldPartnerDesignsAndRuns } from "./fold"

const RUN_FIELDS = [
  "id",
  "design_id",
  "status",
  "run_type",
  "role",
  "quantity",
  "produced_quantity",
  "rejected_quantity",
  "partner_cost_estimate",
  "cost_type",
  "planned_output",
  "produced_output",
  "created_at",
  "started_at",
  "finished_at",
  "completed_at",
  "cancelled_at",
  "parent_run_id",
]

export const readPartnerDesignsAndRuns = async (container: any, partnerId: string) => {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "name"],
    filters: { id: partnerId },
  })
  const partner = partners?.[0]
  if (!partner) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner ${partnerId} not found`)
  }

  const runService: any = container.resolve(PRODUCTION_RUNS_MODULE)
  const runs = await runService.listProductionRuns(
    { partner_id: partnerId },
    { select: RUN_FIELDS, take: 2000, order: { created_at: "DESC" } }
  )

  const { data: links } = await query.graph({
    entity: DesignPartnersLink.entryPoint,
    fields: ["design_id", "stage_role", "role"],
    filters: { partner_id: partnerId },
  })

  const designIds = [
    ...new Set([
      ...(runs as any[]).map((r) => r.design_id).filter(Boolean),
      ...((links || []) as any[]).map((l) => l.design_id).filter(Boolean),
    ]),
  ] as string[]

  const { data: designs } = designIds.length
    ? await query.graph({
        entity: "design",
        fields: ["id", "name", "status", "thumbnail_url", "product_type", "created_at"],
        filters: { id: designIds },
      })
    : { data: [] }

  return {
    partner: { id: partner.id, name: partner.name },
    ...foldPartnerDesignsAndRuns({
      runs: runs as any[],
      designs: (designs || []) as any[],
      links: (links || []) as any[],
    }),
  }
}

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  res.json(await readPartnerDesignsAndRuns(req.scope, req.params.id))
}
