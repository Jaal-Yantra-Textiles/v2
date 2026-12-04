import { PARTNER_CAPABILITY_MODULE } from "../modules/partner_capability"

/**
 * #2753 — can producers find this partner as a maker?
 *
 * The stored column is three-valued on purpose (founder 2026-12-04):
 *   true  → yes, they switched it on
 *   false → no, they switched it off — wins over everything
 *   null  → never decided: ON once they have at least one rate on their card,
 *           because putting a price on your card is itself saying "ask me".
 *
 * Every reader goes through here so "opted in" means one thing everywhere.
 */
export const acceptsPartnerWork = (
  stored: boolean | null | undefined,
  rateCount: number
): boolean => {
  if (stored === false) return false
  if (stored === true) return true
  return rateCount > 0
}

export const countPartnerRates = async (scope: any, partnerId: string): Promise<number> => {
  const service: any = scope.resolve(PARTNER_CAPABILITY_MODULE)
  const [, count] = await service.listAndCountPartnerCapabilityRates(
    { partner_id: partnerId },
    { take: 1 }
  )
  return Number(count ?? 0)
}
