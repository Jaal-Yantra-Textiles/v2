import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import PartnerPromotionLink from "../links/partner-promotion"
import { showCampaignIdentifier } from "./partner-campaign-identifier"

/**
 * Coupons a partner makes for their own store.
 *
 * 🔑 THE FENCE. Core promotions are platform-wide: a code works on any cart
 * that satisfies its rules. So every partner coupon carries one rule the
 * partner never sees and cannot change: `sales_channel_id in [their store's
 * channel]`. Without it a partner's "50% off" would work on the main store and
 * on every other partner's store (founder, 2026-12-22: a partner's coupon
 * works on their store).
 *
 * Everything a partner may put in a rule is listed here; anything else is
 * refused, so a new core attribute is closed until someone opens it on purpose.
 */

export const FENCE_ATTRIBUTE = "sales_channel_id"

/** Who may use the coupon. */
export const PARTNER_RULE_ATTRIBUTES = ["shipping_address.country_code"]
/** What it discounts / what must be bought. Values must be the partner's own products. */
export const PARTNER_ITEM_RULE_ATTRIBUTES = ["items.product.id"]
/** Ids in core's rule-attribute list a partner is shown, per rule type. */
export const PARTNER_VISIBLE_ATTRIBUTE_IDS: Record<string, string[]> = {
  rules: ["country", "currency_code"],
  "target-rules": ["product", "buy_rules_min_quantity", "apply_to_quantity"],
  "buy-rules": ["product", "buy_rules_min_quantity", "apply_to_quantity"],
}

type RuleInput = { id?: string; attribute?: string; operator?: string; values?: unknown; [k: string]: any }

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null ? [] : [String(v)])
const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

export const fenceRule = (salesChannelId: string) => ({
  attribute: FENCE_ATTRIBUTE,
  operator: "in",
  values: [salesChannelId],
})

/** PURE — refuse a rule the partner may not write. `ownProductIds` null = not an item rule list. */
export function assertPartnerRules(
  rules: RuleInput[] | null | undefined,
  kind: "rules" | "item",
  ownProductIds: Set<string> | null = null
): void {
  const allowed = kind === "rules" ? PARTNER_RULE_ATTRIBUTES : PARTNER_ITEM_RULE_ATTRIBUTES
  for (const rule of rules || []) {
    // An update that carries no attribute keeps the one it has; the stored
    // attribute is checked by the caller (`assertRuleIdsEditable`).
    if (rule?.attribute === undefined) continue
    if (!allowed.includes(String(rule.attribute))) {
      throw invalid(`A coupon rule on "${rule.attribute}" is not available.`)
    }
    if (kind === "item") {
      const foreign = asList(rule.values).filter((id) => !ownProductIds?.has(id))
      if (foreign.length) throw invalid("A coupon can only name your own products.")
    }
  }
}

/**
 * PURE — the body core receives for a partner's create. Strips what a partner
 * may not set, checks what they may, and adds the fence.
 */
export function fencePromotionCreate<T extends Record<string, any>>(
  body: T,
  salesChannelId: string,
  ownProductIds: Set<string>,
  ownCampaignIds: Set<string> = new Set()
): T & { rules: RuleInput[] } {
  if (!salesChannelId) throw invalid("Your store has no sales channel yet, so a coupon cannot be limited to it.")
  // `campaign` (a new one made with the coupon) passes: the route links it to the partner.
  const { campaign_id, ...rest } = body as any
  assertOwnCampaignId(campaign_id, ownCampaignIds)

  const rules: RuleInput[] = Array.isArray(rest.rules) ? rest.rules : []
  assertPartnerRules(rules, "rules")
  const method = rest.application_method ? { ...rest.application_method } : rest.application_method
  if (method) {
    assertPartnerRules(method.target_rules, "item", ownProductIds)
    assertPartnerRules(method.buy_rules, "item", ownProductIds)
  }
  return {
    ...rest,
    ...(campaign_id ? { campaign_id } : {}),
    ...(method ? { application_method: method } : {}),
    rules: [...rules, fenceRule(salesChannelId)],
  } as T & { rules: RuleInput[] }
}

/** PURE — a coupon may only join a campaign of the partner's own; anyone else's reads as missing. */
function assertOwnCampaignId(campaignId: string | null | undefined, ownCampaignIds: Set<string>): void {
  if (campaignId && !ownCampaignIds.has(campaignId)) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Campaign with id: ${campaignId} was not found`)
  }
}

/**
 * PURE — an update may not touch rules (they go through the batch routes), and
 * may move the coupon only into a campaign of the partner's own. `campaign_id:
 * null` takes it out, as on the admin route.
 */
export function fencePromotionUpdate<T extends Record<string, any>>(
  body: T,
  ownCampaignIds: Set<string> = new Set()
): T {
  const { rules, ...rest } = body as any
  assertOwnCampaignId(rest.campaign_id, ownCampaignIds)
  if (rules !== undefined) throw invalid("Change a coupon's rules from its Rules section.")
  if (rest.application_method) {
    const { target_rules, buy_rules, ...method } = rest.application_method
    if (target_rules !== undefined || buy_rules !== undefined) {
      throw invalid("Change a coupon's rules from its Rules section.")
    }
    rest.application_method = method
  }
  return rest as T
}

/** PURE — rule ids a batch would update or delete must not include the fence or any rule the partner cannot write. */
export function assertRuleIdsEditable(
  touchedIds: string[],
  existing: Array<{ id: string; attribute?: string | null }>,
  kind: "rules" | "item"
): void {
  const allowed = kind === "rules" ? PARTNER_RULE_ATTRIBUTES : PARTNER_ITEM_RULE_ATTRIBUTES
  const byId = new Map(existing.map((r) => [r.id, r]))
  for (const id of touchedIds) {
    const rule = byId.get(id)
    if (!rule) throw new MedusaError(MedusaError.Types.NOT_FOUND, "That rule is not on this coupon.")
    if (!allowed.includes(String(rule.attribute))) throw invalid("That rule cannot be changed.")
  }
}

/** PURE — what a partner is shown of a rule list: the fence stays out of sight. */
export const hideFence = <T extends { attribute?: string | null }>(rules: T[] | null | undefined): T[] =>
  (rules || []).filter((r) => r?.attribute !== FENCE_ATTRIBUTE)

/**
 * PURE — a promotion as a partner sees it. With `ownCampaignIds`, a campaign
 * that is not the partner's (ours, say) is left out too, and their own is shown
 * under the identifier they typed.
 */
export function presentPromotion<T extends Record<string, any>>(
  promotion: T,
  ownCampaignIds?: Set<string>,
  partnerId?: string
): T {
  if (!promotion) return promotion
  const out: any = { ...promotion }
  if (Array.isArray(promotion.rules)) out.rules = hideFence(promotion.rules)
  if (ownCampaignIds) {
    if (promotion.campaign && !ownCampaignIds.has(promotion.campaign.id)) out.campaign = null
    else if (promotion.campaign && partnerId) out.campaign = showCampaignIdentifier(partnerId, promotion.campaign)
    if (promotion.campaign_id && !ownCampaignIds.has(promotion.campaign_id)) out.campaign_id = null
  }
  return out
}

// ───────────────────────────── reads ─────────────────────────────

export async function listPartnerPromotionIds(container: MedusaContainer, partnerId: string): Promise<string[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: (PartnerPromotionLink as any).entryPoint,
    fields: ["promotion_id"],
    filters: { partner_id: partnerId },
  })
  return [...new Set((data || []).map((r: any) => String(r.promotion_id)).filter(Boolean))] as string[]
}

/** Resolve an id-or-code to a promotion this partner owns, or 404. Never says whether someone else's exists. */
export async function assertPartnerOwnsPromotion(
  container: MedusaContainer,
  partnerId: string,
  idOrCode: string
): Promise<{ id: string }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const notFound = new MedusaError(MedusaError.Types.NOT_FOUND, `Promotion ${idOrCode} was not found`)
  const owned = await listPartnerPromotionIds(container, partnerId)
  if (!owned.length) throw notFound
  if (owned.includes(idOrCode)) return { id: idOrCode }
  const { data } = await query.graph({ entity: "promotion", fields: ["id", "code"], filters: { id: owned } })
  const byCode = (data || []).find((p: any) => p.code === idOrCode)
  if (!byCode) throw notFound
  return { id: String(byCode.id) }
}

/** "Own products" = what the partner's store sells: the products in its sales channel. */
export async function listStoreProductIds(container: MedusaContainer, salesChannelId: string): Promise<Set<string>> {
  if (!salesChannelId) return new Set()
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_sales_channel",
    fields: ["product_id"],
    filters: { sales_channel_id: salesChannelId },
    pagination: { take: 5000 },
  })
  return new Set((data || []).map((r: any) => String(r?.product_id)).filter(Boolean))
}
