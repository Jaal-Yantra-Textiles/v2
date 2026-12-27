/**
 * @route POST /admin/partners/:id/credits/:creditId/cancel — cancel an Open credit (#3095)
 * @scope admin
 *
 * For a credit recording what a maker OWES (a quality failure beyond what was
 * held), cancelling is the write-off: staff decided not to ask for it back.
 * Only an Open credit, and only through the partner it belongs to.
 */
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import PartnerCreditLink from "../../../../../../../links/partner-credit-link"
import { INTERNAL_PAYMENTS_MODULE } from "../../../../../../../modules/internal_payments"
import type { AdminCancelPartnerCreditReq } from "./validators"

export const POST = async (req: MedusaRequest<AdminCancelPartnerCreditReq>, res: MedusaResponse) => {
  const partnerId = String(req.params.id)
  const creditId = String(req.params.creditId)
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any

  // Through the partner link: `partner_credit` has no partner column (#1595).
  const { data } = await query.graph({
    entity: PartnerCreditLink.entryPoint,
    fields: ["partner_credit.*"],
    filters: { partner_id: partnerId },
  })
  const credit = (data || []).map((r: any) => r?.partner_credit).find((c: any) => String(c?.id) === creditId)
  if (!credit) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `credit ${creditId} does not belong to partner ${partnerId}`)
  }
  if (String(credit.status) !== "Open") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Only an Open credit can be cancelled (this one is ${credit.status}).`
    )
  }
  const service: any = req.scope.resolve(INTERNAL_PAYMENTS_MODULE)
  const updated = await service.updatePartnerCredits({
    id: creditId,
    status: "Cancelled",
    metadata: {
      ...(credit.metadata || {}),
      cancelled: { reason: req.validatedBody.reason, by: (req as any).auth_context?.actor_id ?? null, at: new Date().toISOString() },
    },
  })
  res.json({ credit: Array.isArray(updated) ? updated[0] : updated })
}
