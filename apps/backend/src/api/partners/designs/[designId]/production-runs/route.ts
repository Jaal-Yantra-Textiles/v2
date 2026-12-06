/**
 * @file Partner-originated production runs
 * @description Roadmap #6 Phase 4 — a partner creates a SELF-APPROVED
 * production run for their OWN design and makes it themselves (in_house).
 *
 * #2753 (founder 2026-12-05): the `outsourced` mode is RETIRED — it only
 * recorded a sub-partner who was never told or paid. Another maker makes a
 * design through maker estimates (accept → deposit → the maker's own run);
 * the validator refuses `outsourced` with a pointer there. Runs made
 * outsourced before this keep working (the sub-partner can still read them).
 *
 * @module API/Partners/Designs/ProductionRuns
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import { MedusaError } from "@medusajs/framework/utils"
import { createProductionRunWorkflow } from "../../../../../workflows/production-runs/create-production-run"
import { assertPartnerOwnsDesign } from "../../helpers"
import { PartnerCreateProductionRunReq } from "./validators"

export async function POST(
  req: AuthenticatedMedusaRequest<PartnerCreateProductionRunReq> & {
    params: { designId: string }
  },
  res: MedusaResponse
) {
  const { designId } = req.params
  const { partner } = await assertPartnerOwnsDesign(req, designId)

  const body = req.validatedBody

  const { result: createdRun, errors } = await createProductionRunWorkflow(
    req.scope
  ).run({
    input: {
      design_id: designId,
      // Originator + lifecycle driver.
      partner_id: partner.id,
      quantity: body.quantity ?? 1,
      run_type: body.run_type ?? "production",
      // Self-approved AND self-started: a partner running their own
      // production owns the decision (no admin gate) and is ready to
      // work it immediately — so it enters `in_progress`, which also
      // unlocks consumption logging + completion via the existing
      // partner lifecycle endpoints. (The dispatch→accept dance only
      // applies to admin-assigned runs.)
      status: "in_progress",
      execution_mode: "in_house",
      sub_partner_id: null,
      planned_output: body.planned_output ?? undefined,
      metadata: {
        ...(body.metadata ?? {}),
        source: "partner.self_serve",
      },
    },
  })

  if (errors?.length) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `Failed to create production run: ${errors
        .map((e: any) => e?.error?.message || String(e))
        .join(", ")}`
    )
  }

  res.status(201).json({ production_run: createdRun })
}
