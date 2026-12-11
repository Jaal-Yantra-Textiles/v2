import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import {
  partnerCanSeeShippingOptionType,
  stampOwnerCode,
} from "../../../shipping-option-types/ownership"

/**
 * Shipping option types are platform-wide rows. A partner's shipping option
 * may point at a shared type or one this partner created — never another
 * partner's (see shipping-option-types/ownership.ts).
 */

/** PURE: the existing type id a request body points at (`type_id` or `type.id`). */
export const requestedShippingOptionTypeId = (
  body: Record<string, any> | null | undefined
): string | null => {
  if (!body) return null
  if (typeof body.type_id === "string" && body.type_id) return body.type_id
  const nested = body.type
  if (nested && typeof nested === "object" && typeof nested.id === "string" && nested.id) {
    return nested.id
  }
  return null
}

/** PURE: may this partner attach the (loaded) type? Missing → no. */
export const partnerMayUseShippingOptionType = (
  type: { code?: string | null } | null | undefined,
  partnerId: string
): boolean => partnerCanSeeShippingOptionType(type, partnerId)

/**
 * PURE: an inline `type: { label, code }` on create mints a NEW type row.
 * Stamp its code as this partner's so it doesn't become a shared type every
 * other partner sees.
 */
export const stampInlineShippingOptionType = <T extends { code?: string } | undefined>(
  type: T,
  partnerId: string
): T => {
  if (!type || typeof type.code !== "string" || !type.code) return type
  return { ...type, code: stampOwnerCode(type.code, partnerId) }
}

/** Throws NOT_FOUND unless the body's type (if any) is shared or this partner's. */
export const assertPartnerMayUseRequestedType = async (
  container: MedusaContainer,
  body: Record<string, any> | null | undefined,
  partnerId: string
): Promise<void> => {
  const typeId = requestedShippingOptionTypeId(body)
  if (!typeId) return
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "shipping_option_type",
    fields: ["id", "code"],
    filters: { id: typeId },
  })
  if (!partnerMayUseShippingOptionType((data?.[0] as any) ?? null, partnerId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Shipping option type not found")
  }
}
