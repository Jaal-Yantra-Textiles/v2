import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import PartnerPromotionLink from "../links/partner-promotion"
import PartnerStoreLink from "../links/partner-stores-link"

/**
 * #3014 — whose coupon works in whose store.
 *
 *  - A partner's own coupon works in that partner's store (and only there:
 *    the fence in `partner-promotions.ts`).
 *  - JYT's coupons work on JYT's own stores, always.
 *  - JYT's coupons work in a PARTNER's store only when that partner has
 *    switched it on (`partner.accepts_platform_coupons`). Off by default: the
 *    discount comes out of the partner's sale, so it is their yes to give
 *    (founder, 2026-12-22).
 *
 * Scope: coupon CODES. An automatic promotion has no code and never passes
 * through here; none exists on prod (checked 2026-12-22). If one is ever made,
 * give it a sales-channel rule.
 */

export const COUPON_NOT_FOR_THIS_STORE = "This code does not work in this store."

export type StoreOwner = { partnerId: string; acceptsPlatformCoupons: boolean } | null

/**
 * Pure. `ownerPartnerIds` are the partners who made the coupon (empty = it is
 * JYT's). `storeOwner` is the partner whose store the cart is in (null = one
 * of JYT's own stores).
 */
export const couponAllowedInStore = (ownerPartnerIds: string[], storeOwner: StoreOwner): boolean => {
  if (!storeOwner) return true
  if (ownerPartnerIds.length) return ownerPartnerIds.includes(storeOwner.partnerId)
  return storeOwner.acceptsPlatformCoupons === true
}

/** The codes a request is trying to put on the cart. Removing a code is always fine. */
export const codesBeingApplied = (input: { promo_codes?: unknown; action?: unknown } | undefined): string[] => {
  if (String(input?.action ?? "add").toLowerCase() === "remove") return []
  const codes = Array.isArray(input?.promo_codes) ? input!.promo_codes : []
  return [...new Set(codes.filter((c): c is string => typeof c === "string" && !!c.trim()).map((c) => c.trim()))]
}

/**
 * Pure. A sales channel is a partner's only when EVERY store that sells
 * through it belongs to that one partner. If any store on the channel has no
 * partner (it is JYT's), or two partners share it, the channel is treated as
 * JYT's own and nothing is refused: a wrong "no" here would switch off our
 * coupons on our own shop.
 */
export const partnerOwningEveryStore = (
  storeIds: string[],
  links: { partner_id?: string | null; store_id?: string | null }[]
): string | null => {
  if (!storeIds.length) return null
  const owners = new Set<string>()
  for (const storeId of storeIds) {
    const partnerIds = links.filter((l) => l.store_id === storeId && l.partner_id).map((l) => l.partner_id as string)
    if (!partnerIds.length) return null
    partnerIds.forEach((id) => owners.add(id))
  }
  return owners.size === 1 ? [...owners][0] : null
}

/** The partner whose store sells through this sales channel, or null for JYT's own. */
export const storeOwnerOfChannel = async (
  container: MedusaContainer,
  salesChannelId: string | null | undefined
): Promise<StoreOwner> => {
  if (!salesChannelId) return null
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id"],
    filters: { default_sales_channel_id: salesChannelId },
  })
  const storeIds = (stores || []).map((s: any) => s.id).filter(Boolean)
  if (!storeIds.length) return null
  const { data: links } = await query.graph({
    entity: PartnerStoreLink.entryPoint,
    fields: ["partner_id", "store_id"],
    filters: { store_id: storeIds },
  })
  const partnerId = partnerOwningEveryStore(storeIds, links || [])
  if (!partnerId) return null
  const partnerService: any = container.resolve("partner")
  const partner = await partnerService.retrievePartner(partnerId, { select: ["id", "accepts_platform_coupons"] })
  return { partnerId, acceptsPlatformCoupons: partner?.accepts_platform_coupons === true }
}

/**
 * Refuses a coupon code that may not be used in the cart's store. A code that
 * matches no coupon is left to Medusa, which already ignores it.
 */
export const assertCouponsAllowedOnCart = async (
  container: MedusaContainer,
  cart: { sales_channel_id?: string | null } | null | undefined,
  codes: string[]
): Promise<void> => {
  if (!codes.length) return
  const storeOwner = await storeOwnerOfChannel(container, cart?.sales_channel_id)
  if (!storeOwner) return

  const promotionService: any = container.resolve(Modules.PROMOTION)
  const promotions: any[] = await promotionService.listPromotions({ code: codes }, { select: ["id", "code"] })
  if (!promotions.length) return

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: PartnerPromotionLink.entryPoint,
    fields: ["partner_id", "promotion_id"],
    filters: { promotion_id: promotions.map((p) => p.id) },
  })
  const ownersOf = (promotionId: string): string[] =>
    (links || []).filter((l: any) => l.promotion_id === promotionId).map((l: any) => l.partner_id)

  for (const promotion of promotions) {
    if (!couponAllowedInStore(ownersOf(promotion.id), storeOwner)) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, COUPON_NOT_FOR_THIS_STORE)
    }
  }
}
