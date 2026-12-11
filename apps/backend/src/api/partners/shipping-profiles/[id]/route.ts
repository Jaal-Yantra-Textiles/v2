import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import { deleteShippingProfileWorkflow } from "@medusajs/medusa/core-flows"
import { getPartnerFromAuthContext } from "../../helpers"
import { partnerCanSeeProfile, partnerOwnsProfile } from "../../../../lib/shipping-profile-selection"

/**
 * The profile, if this partner may see it; 404 otherwise (the same answer as
 * a missing id, so another partner's profile ids cannot be probed).
 */
async function loadVisibleProfile(req: AuthenticatedMedusaRequest, partnerId: string) {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "shipping_profiles",
    fields: ["*"],
    filters: { id: req.params.id },
  })
  const profile = data?.[0]
  if (!profile || !partnerCanSeeProfile(profile, partnerId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Shipping profile ${req.params.id} not found`)
  }
  return profile
}

/** Only a profile the partner created may be changed or deleted. */
function assertOwned(profile: any, partnerId: string) {
  if (!partnerOwnsProfile(profile, partnerId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This shipping profile is shared and can only be changed by JYT"
    )
  }
}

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

  const profile = await loadVisibleProfile(req, partner.id)
  res.json({ shipping_profile: profile })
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

  const { id } = req.params
  const profile = await loadVisibleProfile(req, partner.id)
  assertOwned(profile, partner.id)
  // name/type only: metadata carries the owner and must not be rewritten
  const body = (req.body || {}) as Record<string, unknown>
  const fulfillmentService = req.scope.resolve(Modules.FULFILLMENT)
  const updated = await fulfillmentService.updateShippingProfiles(
    { id },
    {
      ...(typeof body.name === "string" ? { name: body.name } : {}),
      ...(typeof body.type === "string" ? { type: body.type } : {}),
    } as any,
  )

  res.json({ shipping_profile: updated })
}

export const DELETE = async (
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

  const { id } = req.params
  const profile = await loadVisibleProfile(req, partner.id)
  assertOwned(profile, partner.id)
  await deleteShippingProfileWorkflow(req.scope).run({ input: { ids: [id] } })

  res.json({ id, object: "shipping_profile", deleted: true })
}
