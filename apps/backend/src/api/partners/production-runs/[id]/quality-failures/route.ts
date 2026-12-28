/**
 * @route GET  /partners/production-runs/:id/quality-failures — quality failures on my run (#3095)
 * @route POST /partners/production-runs/:id/quality-failures — the maker reports one on their own run
 * @scope partner
 *
 * Only the maker on the run; anyone else gets a 404.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { PRODUCTION_RUNS_MODULE } from "../../../../../modules/production_runs"
import {
  listRunQualityFailures,
  recordRunQualityFailure,
} from "../../../../../workflows/production-runs/lib/run-quality-failures"
import { getPartnerFromAuthContext } from "../../../helpers"
import type { PartnerRecordRunQualityFailureReq } from "./validators"

const partnerOf = async (req: AuthenticatedMedusaRequest<any>) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  return partner
}

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  const run: any = await (req.scope.resolve(PRODUCTION_RUNS_MODULE) as any)
    .retrieveProductionRun(req.params.id)
    .catch(() => null)
  if (!run || String(run.partner_id) !== String(partner.id)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Production run ${req.params.id} not found`)
  }
  const failures = await listRunQualityFailures(req.scope, run.id)
  res.json({ quality_failures: failures, count: failures.length })
}

export const POST = async (req: AuthenticatedMedusaRequest<PartnerRecordRunQualityFailureReq>, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  const body = req.validatedBody
  const failure = await recordRunQualityFailure(req.scope, {
    run_id: req.params.id,
    quantity: body.quantity,
    fault: body.fault,
    reason: body.reason,
    notes: body.notes ?? null,
    photos: body.photos ?? null,
    actor: { type: "partner", id: partner.id },
    partner_scope: partner.id,
  })
  res.status(201).json({ quality_failure: failure })
}
