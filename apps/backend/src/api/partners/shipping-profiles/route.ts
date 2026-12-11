import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createShippingProfilesWorkflow } from "@medusajs/medusa/core-flows"
import { getPartnerFromAuthContext } from "../helpers"
import { z } from "@medusajs/framework/zod"

import { PROFILE_OWNER_KEY, partnerCanSeeProfile } from "../../../lib/shipping-profile-selection"

const PartnerCreateShippingProfileReq = z.object({
  name: z.string().min(1),
  type: z.string().min(1),
})

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: all } = await query.graph({
    entity: "shipping_profiles",
    fields: ["*"],
  })
  // Only the profiles this partner may use: never JYT's house profile or
  // another partner's (their names carry the other business's name).
  const profiles = (all || []).filter((p: any) => partnerCanSeeProfile(p, partner.id))

  res.json({
    shipping_profiles: profiles,
    count: profiles.length,
    offset: 0,
    limit: 20,
  })
}

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "No partner associated with this account"
    )
  }

  const body = PartnerCreateShippingProfileReq.parse(req.body)

  const { result } = await createShippingProfilesWorkflow(req.scope).run({
    input: {
      // The step hands `data` straight to the fulfillment module, whose model
      // has `metadata`; only the workflow's input type omits it.
      data: [{ ...body, metadata: { [PROFILE_OWNER_KEY]: partner.id } } as any],
    },
  })

  res.status(201).json({ shipping_profile: result[0] })
}
