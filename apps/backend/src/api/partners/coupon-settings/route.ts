import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { z } from "@medusajs/framework/zod"

import { getPartnerFromAuthContext } from "../helpers"
import { MedusaError } from "@medusajs/framework/utils"

export const UpdatePartnerCouponSettings = z
  .object({ accepts_platform_coupons: z.boolean() })
  .strict()
export type UpdatePartnerCouponSettingsInput = z.infer<typeof UpdatePartnerCouponSettings>

const partnerOf = async (req: AuthenticatedMedusaRequest) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  return partner
}

/**
 * GET /partners/coupon-settings
 *
 * #3014 — does this partner let JYT's own coupons work in their store. Off
 * unless they switched it on. Their own coupons are not affected either way.
 *
 * 200: { coupon_settings: { accepts_platform_coupons } }
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await partnerOf(req)
  const partnerService: any = req.scope.resolve("partner")
  const row = await partnerService.retrievePartner(partner.id, { select: ["id", "accepts_platform_coupons"] })
  res.json({ coupon_settings: { accepts_platform_coupons: row?.accepts_platform_coupons === true } })
}

/** POST /partners/coupon-settings   { accepts_platform_coupons: boolean } */
export const POST = async (
  req: AuthenticatedMedusaRequest<UpdatePartnerCouponSettingsInput>,
  res: MedusaResponse
) => {
  const partner = await partnerOf(req)
  const partnerService: any = req.scope.resolve("partner")
  await partnerService.updatePartners({
    id: partner.id,
    accepts_platform_coupons: req.validatedBody.accepts_platform_coupons,
  })
  // Read the row back: the answer is what is stored, not what was asked for.
  const row = await partnerService.retrievePartner(partner.id, { select: ["id", "accepts_platform_coupons"] })
  res.json({ coupon_settings: { accepts_platform_coupons: row?.accepts_platform_coupons === true } })
}
