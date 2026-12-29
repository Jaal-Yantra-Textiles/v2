/**
 * @route GET  /partners/production-runs/:id/quality-failures — failed pieces on a run, for its maker or the producer who hired them (#3095)
 * @route POST /partners/production-runs/:id/quality-failures — the maker reports one on their own run, or the producer one they found after passing the work
 * @scope partner
 *
 * Reading: the maker sees their failures and what of their pay is held; the
 * producer sees the same pieces without the maker's money, and their own
 * checks. Recording: the maker on the run, or for 7 days after passing it the
 * producer. Anyone else gets a 404.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { reportFailedPieces } from "../../../../../lib/producer-failure-report"
import { readRunQuality, viewFailureForMaker, viewFailureForProducer } from "../../../../../lib/run-quality-view"
import { retrieveRunForMakerOrProducer } from "../../../../../lib/producer-run-access"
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
  const said = {
    run_id: req.params.id,
    quantity: body.quantity,
    reason: body.reason,
    notes: body.notes ?? null,
    photos: body.photos ?? null,
  }

  const run: any = await retrieveRunForMakerOrProducer(req.scope, req.params.id, partner.id)
  if (run.partner_id !== partner.id) {
    if (body.fault === "not_maker") {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Only failed work by the maker is reported here.")
    }
    const reported = await reportFailedPieces(req.scope, { ...said, producer_id: partner.id })
    return res.status(201).json({ quality_failure: viewFailureForProducer(reported) })
  }

  if (!body.fault) throw new MedusaError(MedusaError.Types.INVALID_DATA, "Say whose fault it was: maker or not_maker")
  const failure = await recordRunQualityFailure(req.scope, {
    ...said,
    fault: body.fault,
    actor: { type: "partner", id: partner.id },
    partner_scope: partner.id,
  })
  res.status(201).json({ quality_failure: viewFailureForMaker(failure) })
}
