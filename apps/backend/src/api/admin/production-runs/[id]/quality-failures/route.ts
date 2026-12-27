/**
 * @route GET  /admin/production-runs/:id/quality-failures — the run's quality failures (#3095)
 * @route POST /admin/production-runs/:id/quality-failures — staff record one
 * @scope admin
 *
 * A failure that is the maker's fault goes to rework at once; one that is not
 * never touches the maker's pay.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import {
  listRunQualityFailures,
  recordRunQualityFailure,
} from "../../../../../workflows/production-runs/lib/run-quality-failures"
import type { AdminRecordRunQualityFailureReq } from "./validators"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const failures = await listRunQualityFailures(req.scope, req.params.id)
  res.json({ quality_failures: failures, count: failures.length })
}

export const POST = async (req: AuthenticatedMedusaRequest<AdminRecordRunQualityFailureReq>, res: MedusaResponse) => {
  const body = req.validatedBody
  const failure = await recordRunQualityFailure(req.scope, {
    run_id: req.params.id,
    quantity: body.quantity,
    fault: body.fault,
    reason: body.reason,
    notes: body.notes ?? null,
    photos: body.photos ?? null,
    actor: { type: "admin", id: req.auth_context?.actor_id ?? null },
  })
  res.status(201).json({ quality_failure: failure })
}
