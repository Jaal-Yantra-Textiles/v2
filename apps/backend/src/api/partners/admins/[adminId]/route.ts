import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { actedBy, partnerActorForRequest } from "../../../../lib/partner-actor"
import { PARTNER_MODULE } from "../../../../modules/partner"
import type PartnerService from "../../../../modules/partner/service"
import type { ChangeTeamMemberBody } from "../validators"

/**
 * PATCH /partners/admins/:adminId
 *
 * Change a team member's role, and/or switch their access off or on
 * (`is_active`). OWNER ONLY. The last active owner cannot be demoted or
 * switched off, and nobody switches themself off. A member of another partner
 * is "not found". The rules and the lock that makes them hold under two
 * requests at once: `PartnerService.changeTeamMember`.
 *
 * A switched-off member is signed out at once: their next request is refused.
 */
export const PATCH = async (
  req: AuthenticatedMedusaRequest<ChangeTeamMemberBody>,
  res: MedusaResponse
) => {
  const actor = await partnerActorForRequest(req)
  if (!actor) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }
  const by = await actedBy(req)
  const partnerService: PartnerService = req.scope.resolve(PARTNER_MODULE)
  const result = await partnerService.changeTeamMember(actor.partner_id, {
    actorId: actor.admin?.id ?? null,
    actorName: by?.name ?? null,
    targetId: req.params.adminId,
    change: req.validatedBody,
  })
  if (!result.ok) {
    return res.status(result.status).json({ message: result.message })
  }
  if (result.changed) {
    req.scope
      .resolve(ContainerRegistrationKeys.LOGGER)
      .info(
        `[partner-team] partner ${actor.partner_id}: ${by?.admin_id ?? "unknown"} changed ${result.admin.id} ` +
          `(${JSON.stringify(req.validatedBody)})`
      )
  }
  res.json({ admin: result.admin })
}
