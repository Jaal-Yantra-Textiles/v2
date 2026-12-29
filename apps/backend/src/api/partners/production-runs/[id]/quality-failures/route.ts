/**
 * @route GET  /partners/production-runs/:id/quality-failures — failed pieces on a run, for its maker or the producer who hired them (#3095)
 * @route POST /partners/production-runs/:id/quality-failures — the maker reports one on their own run
 * @scope partner
 *
 * Reading: the maker sees their failures and what of their pay is held; the
 * producer sees the same pieces without the maker's money, and their own
 * checks. Recording: only the maker on the run. Anyone else gets a 404.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { readRunQuality } from "../../../../../lib/run-quality-view"
import { recordRunQualityFailure } from "../../../../../workflows/production-runs/lib/run-quality-failures"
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
  res.json(await readRunQuality(req.scope, req.params.id, partner.id))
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
