import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { PARTNER_MODULE } from "../../../modules/partner"
import { linkDesignPartnerWorkflow } from "../../../workflows/designs/partner/link-design-to-partner"

/**
 * #2932 — admin can make a design PARTNER-OWNED, the same state the partner
 * app's own "new design" produces (`POST /partners/designs`): `owner_partner_id`
 * set AND the partner linked to the design. Ownership alone would hide it from
 * the partner's list, which reads the link.
 */

export const assertPartnerExists = async (scope: MedusaContainer, partnerId: string) => {
  const partnerService: any = scope.resolve(PARTNER_MODULE)
  const [partner] = await partnerService.listPartners({ id: partnerId }, { select: ["id"], take: 1 })
  if (!partner) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner with id: ${partnerId} was not found`)
  }
}

/** Idempotent on the (design, partner) pair, like the partner create path. */
export const linkOwnerPartner = async (scope: MedusaContainer, designId: string, partnerId: string) => {
  await linkDesignPartnerWorkflow(scope).run({
    input: { design_id: designId, partners: [{ partner_id: partnerId }] },
  })
}
