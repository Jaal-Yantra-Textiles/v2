import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { createShippingProfilesWorkflow } from "@medusajs/medusa/core-flows"
import { z } from "@medusajs/framework/zod"

import { getPartnerFromAuthContext, tryGetPartnerSalesChannelId } from "../helpers"
import { resolveHouseSalesChannelId } from "../../../lib/partner-shipping-profile"
import {
  PROFILE_OWNER_KEY,
  partnerCanSeeProfile,
  previewNewProductProfileId,
  shippingSideForProduct,
  type ShippingSide,
} from "../../../lib/shipping-profile-selection"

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
    // Additive: the list rows above are untouched (shipped apps decode them).
    new_product_shipping_profile: await previewNewProductProfile(
      req,
      all || [],
      partner.id
    ),
  })
}

/**
 * The profile a product created now will land on — what the create form
 * pre-selects. The server still decides it at create time
 * (`create-partner-product`, #1983); this only shows the answer in advance, so
 * the form never offers a choice the server would ignore.
 *
 * Read-only: unlike `resolveProductShippingProfileId` it never CREATES the
 * partner profile — a GET must not write. `id: null` with `side: "partner"`
 * means the profile is made on the first product save.
 */
const previewNewProductProfile = async (
  req: AuthenticatedMedusaRequest,
  allProfiles: any[],
  partnerId: string
): Promise<{
  id: string | null
  name: string | null
  side: ShippingSide
  visible: boolean
}> => {
  const { salesChannelId } = await tryGetPartnerSalesChannelId(
    req.auth_context,
    req.scope
  )
  const houseChannelId = await resolveHouseSalesChannelId(req.scope)
  // Same fallback as `resolveProductShippingProfileId`: unknown house → partner.
  const side: ShippingSide =
    shippingSideForProduct(
      salesChannelId ? [salesChannelId] : [],
      houseChannelId
    ) ?? "partner"
  const id = previewNewProductProfileId(allProfiles, side)
  const row = id ? allProfiles.find((p: any) => p.id === id) : null
  const visible = !!row && partnerCanSeeProfile(row, partnerId)
  return {
    id,
    // The house profile's name is ours, not the partner's: never sent.
    name: visible ? row.name : null,
    side,
    visible,
  }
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
