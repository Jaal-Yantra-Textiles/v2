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
import { resolvePartnerTemplateSelection } from "../../../../../lib/partner-task-templates"
import { attachProductionRunTasksWorkflow } from "../../../../../workflows/production-runs/attach-production-run-tasks"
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

  // A pick naming a template that is not JYT's or this partner's is refused
  // before the run exists.
  if (body.task_template_ids?.length) {
    await resolvePartnerTemplateSelection(req.scope, partner.id, body.task_template_ids)
  }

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

  // The run's steps (founder 2026-12-28): the pick, else JYT's defaults. The
  // run exists either way; a failure here is reported, never hidden.
  let steps: { template_ids: string[]; task_ids: string[]; skipped: string | null } | null = null
  let stepsError: string | null = null
  try {
    const { result } = await attachProductionRunTasksWorkflow(req.scope).run({
      input: {
        production_run_id: String((createdRun as any).id),
        template_ids: body.task_template_ids ?? null,
        picked_by_partner_id: partner.id,
        kind: "stitching",
        enforce_jyt_check: true,
      },
    })
    steps = { template_ids: result.template_ids, task_ids: result.task_ids, skipped: result.skipped }
  } catch (e: any) {
    stepsError = String(e?.message ?? e)
    req.scope.resolve("logger").warn(`[run-steps] own run ${(createdRun as any).id} has no steps: ${stepsError}`)
  }

  res.status(201).json({ production_run: createdRun, steps, steps_error: stepsError })
}
