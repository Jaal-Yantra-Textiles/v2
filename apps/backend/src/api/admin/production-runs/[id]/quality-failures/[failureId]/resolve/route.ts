/**
 * @route POST /admin/production-runs/:id/quality-failures/:failureId/resolve — staff decide (#3095)
 * @scope admin
 *
 * - `rework_again` — another rework try (at most two in all).
 * - `rework_failed` — settle against the maker: the held part of the run's
 *   payout first, anything beyond recorded as owed (an Open partner credit).
 * - `waive` — nothing moves.
 * - `fault_is_maker` — staff correct a "not the maker's fault" report (often
 *   the maker's own) to the maker's fault; it then goes to rework.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PRODUCTION_RUNS_MODULE } from "../../../../../../../modules/production_runs"
import {
  describeDeduction,
  notifyMaker,
  setRunQualityFailureFaultToMaker,
  startRunRework,
  waiveRunQualityFailure,
} from "../../../../../../../workflows/production-runs/lib/run-quality-failures"
import { settleRunQualityFailureWorkflow } from "../../../../../../../workflows/production-runs/settle-run-quality-failure"
import type { AdminResolveRunQualityFailureReq } from "../../validators"

export const POST = async (req: AuthenticatedMedusaRequest<AdminResolveRunQualityFailureReq>, res: MedusaResponse) => {
  const runs: any = req.scope.resolve(PRODUCTION_RUNS_MODULE)
  const failure: any = await runs.retrieveRunQualityFailure(req.params.failureId).catch(() => null)
  if (!failure || String(failure.production_run_id) !== String(req.params.id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Quality failure ${req.params.failureId} not found on this run`)
  }
  const actorId = req.auth_context?.actor_id ?? null
  const { action } = req.validatedBody

  if (action === "waive") {
    const waived = await waiveRunQualityFailure(req.scope, failure.id, actorId)
    return res.json({ quality_failure: waived })
  }

  if (action === "fault_is_maker") {
    const changed = await setRunQualityFailureFaultToMaker(req.scope, failure.id, actorId)
    return res.json({ quality_failure: changed })
  }

  if (action === "rework_again") {
    if (!["open", "reworked"].includes(String(failure.status))) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Only a failure that is open or was reworked can be sent for rework again (this one is ${failure.status}).`
      )
    }
    const out = await startRunRework(req.scope, failure.id)
    return res.json({ quality_failure: await runs.retrieveRunQualityFailure(failure.id), rework: out })
  }

  const { result } = await settleRunQualityFailureWorkflow(req.scope).run({
    input: { failure_id: failure.id, actor_id: actorId },
  })
  const told = describeDeduction({ ...result, currency_code: failure.currency_code })
  await notifyMaker(req.scope, {
    partner_id: result.partner_id,
    run_id: result.production_run_id,
    title: "Deduction for pieces that could not be reworked",
    description: told + ".",
    key: `run_quality_failure:${result.failure_id}:deducted`,
    whatsapp: told + ".",
  })
  return res.json({ quality_failure: await runs.retrieveRunQualityFailure(failure.id), settlement: result })
}
