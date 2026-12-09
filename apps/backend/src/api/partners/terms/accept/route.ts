import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import {
  TERMS_DOCS,
  termsAcceptance,
  termsStatus,
  termsStatusFor,
  withTermsAcceptedFor,
  type TermsKind,
} from "../../../../lib/seller-terms"
import { PARTNER_MODULE } from "../../../../modules/partner"
import { requirePartner } from "../../capabilities/require-partner"
import type { PartnerTermsAcceptReq } from "../validators"

/**
 * POST /partners/terms/accept — an existing partner accepts the CURRENT
 * version of one terms document: the seller and maker terms
 * (jaalyantra.com/seller-terms, the default) or, with `kind: "supply"`, the
 * terms for making and supplying for JYT (jaalyantra.com/supply-terms, #2732).
 * Only the current version can be accepted: a stale screen must not record
 * agreement to text the partner never saw. The server stamps when and from
 * where; the previous acceptance is kept in history. Idempotent per version.
 *
 * The response's `terms` is the status of the document just accepted.
 */
export const POST = async (req: AuthenticatedMedusaRequest<PartnerTermsAcceptReq>, res: MedusaResponse) => {
  const partner = await requirePartner(req)
  const body = req.validatedBody as PartnerTermsAcceptReq
  const kind: TermsKind = body.kind ?? "seller"
  const doc = TERMS_DOCS[kind]
  if (body.version !== doc.version) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The terms have changed since this page was opened. Reload to read the current terms."
    )
  }
  const status = (meta: any) => (kind === "seller" ? termsStatus(meta) : termsStatusFor(kind, meta))
  const service: any = req.scope.resolve(PARTNER_MODULE)
  const current = await service.retrievePartner(partner.id, { select: ["id", "metadata"] })
  if (!status(current?.metadata).needs_acceptance) {
    return res.json({ terms: status(current?.metadata) })
  }
  const metadata = withTermsAcceptedFor(
    kind,
    current?.metadata,
    termsAcceptance(doc.version, req.headers as any, (req as any).ip)
  )
  await service.updatePartners({ id: partner.id, metadata })
  res.json({ terms: status(metadata) })
}
