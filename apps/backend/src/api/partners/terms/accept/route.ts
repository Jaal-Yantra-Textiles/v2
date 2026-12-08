import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  SELLER_TERMS_VERSION,
  termsAcceptance,
  termsStatus,
  withTermsAccepted,
} from "../../../../lib/seller-terms"
import { PARTNER_MODULE } from "../../../../modules/partner"
import { requirePartner } from "../../capabilities/require-partner"
import type { PartnerTermsAcceptReq } from "../validators"

/**
 * POST /partners/terms/accept — an existing partner accepts the CURRENT
 * seller and maker terms (jaalyantra.com/seller-terms). Only the current
 * version can be accepted: a stale screen must not record agreement to text
 * the partner never saw. The server stamps when and from where; the previous
 * acceptance is kept in history. Idempotent for the same version.
 */
export const POST = async (req: AuthenticatedMedusaRequest<PartnerTermsAcceptReq>, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const body = req.validatedBody as PartnerTermsAcceptReq
  if (body.version !== SELLER_TERMS_VERSION) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The terms have changed since this page was opened. Reload to read the current terms."
    )
  }
  const service: any = req.scope.resolve(PARTNER_MODULE)
  const current = await service.retrievePartner(partner.id, { select: ["id", "metadata"] })
  if (!termsStatus(current?.metadata).needs_acceptance) {
    return res.json({ terms: termsStatus(current?.metadata) })
  }
  const metadata = withTermsAccepted(
    current?.metadata,
    termsAcceptance(SELLER_TERMS_VERSION, req.headers as any, (req as any).ip)
  )
  await service.updatePartners({ id: partner.id, metadata })
  res.json({ terms: termsStatus(metadata) })
}
