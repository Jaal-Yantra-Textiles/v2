import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import {
  addOrRemoveCampaignPromotionsWorkflow,
  deleteCampaignsWorkflow,
  updatePromotionsWorkflow,
} from "@medusajs/medusa/core-flows"

import PartnerCampaignLink from "../links/partner-campaign"
import { PARTNER_MODULE } from "../modules/partner"
import { showCampaignIdentifier, storeIdentifierFilters } from "./partner-campaign-identifier"
import { listPartnerPromotionIds, presentPromotion } from "./partner-promotions"

/**
 * Campaigns a partner makes for their own coupons (a shared budget and dates).
 *
 * Core campaigns are platform-wide rows with no owner, so the
 * `partner_campaign` link says whose each one is. Nothing here ever tells a
 * partner that someone else's campaign exists: a foreign id reads as missing.
 */

/**
 * Everything `?fields=` may name on a partner campaign route. Core's admin
 * route takes any path; here an open list would let a partner walk from their
 * campaign through links into other records. Unlisted paths are dropped.
 */
export const PARTNER_CAMPAIGN_FIELDS = [
  "id",
  "name",
  "description",
  "currency",
  "campaign_identifier",
  "starts_at",
  "ends_at",
  "created_at",
  "updated_at",
  "deleted_at",
  "budget",
  "budget.id",
  "budget.type",
  "budget.currency_code",
  "budget.limit",
  "budget.used",
  "budget.attribute",
  "budget.usages",
  "promotions",
  "promotions.id",
  "promotions.code",
  "promotions.type",
  "promotions.status",
  "promotions.is_automatic",
  "promotions.is_tax_inclusive",
  "promotions.campaign_id",
  "promotions.created_at",
  "promotions.updated_at",
]

const notFound = (id: string) => new MedusaError(MedusaError.Types.NOT_FOUND, `Campaign with id: ${id} was not found`)

export async function listPartnerCampaignIds(container: MedusaContainer, partnerId: string): Promise<string[]> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: (PartnerCampaignLink as any).entryPoint,
    fields: ["campaign_id"],
    filters: { partner_id: partnerId },
  })
  return [...new Set((data || []).map((r: any) => String(r.campaign_id)).filter(Boolean))] as string[]
}

/** The partner owns this campaign and it still exists, or 404. */
export async function assertPartnerOwnsCampaign(
  container: MedusaContainer,
  partnerId: string,
  campaignId: string
): Promise<void> {
  if (!(await listPartnerCampaignIds(container, partnerId)).includes(campaignId)) throw notFound(campaignId)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "campaign", fields: ["id"], filters: { id: campaignId } })
  if (!data?.length) throw notFound(campaignId)
}

/**
 * Coupons going into or out of a partner's campaign must be the partner's own,
 * and a coupon we placed in a campaign of ours is not theirs to move out.
 */
export async function assertCampaignPromotions(
  container: MedusaContainer,
  partnerId: string,
  promotionIds: string[]
): Promise<void> {
  if (!promotionIds.length) return
  const missing = (id: string) => new MedusaError(MedusaError.Types.NOT_FOUND, `Promotion ${id} was not found`)
  const owned = new Set(await listPartnerPromotionIds(container, partnerId))
  const foreign = promotionIds.find((id) => !owned.has(id))
  if (foreign) throw missing(foreign)

  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "promotion",
    fields: ["id", "campaign_id"],
    filters: { id: promotionIds },
  })
  const rows = new Map<string, any>((data || []).map((p: any) => [p.id, p]))
  const deleted = promotionIds.find((id) => !rows.has(id))
  if (deleted) throw missing(deleted)
  const ownCampaigns = new Set(await listPartnerCampaignIds(container, partnerId))
  if ([...rows.values()].some((p) => p.campaign_id && !ownCampaigns.has(p.campaign_id))) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "That coupon is in a campaign you do not manage.")
  }
}

export async function linkCampaignToPartner(
  container: MedusaContainer,
  partnerId: string,
  campaignId: string
): Promise<void> {
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  await link.create({
    [PARTNER_MODULE]: { partner_id: partnerId },
    [Modules.PROMOTION]: { campaign_id: campaignId },
  })
}

/** PURE — a campaign as its partner sees it: only their own coupons, never the store fence. */
export function presentCampaign<T extends Record<string, any>>(campaign: T, ownPromotionIds: Set<string>): T {
  if (!campaign || !Array.isArray(campaign.promotions)) return campaign
  return {
    ...campaign,
    promotions: campaign.promotions.filter((p: any) => ownPromotionIds.has(p?.id)).map((p: any) => presentPromotion(p)),
  }
}

/** Read campaigns for a partner route. `ids` are ids the caller already proved are theirs. */
export async function readPartnerCampaigns(
  container: MedusaContainer,
  partnerId: string,
  input: { ids: string[]; fields: string[]; filters?: Record<string, any>; pagination?: Record<string, any> }
): Promise<{ campaigns: any[]; metadata: any }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  // Ownership of a nested coupon is judged by its id, so the id is always read.
  const nested = input.fields.some((f) => f.startsWith("promotions"))
  const { data, metadata } = await query.graph({
    entity: "campaign",
    fields: nested ? [...new Set([...input.fields, "promotions.id"])] : input.fields,
    filters: { ...storeIdentifierFilters(partnerId, input.filters || {}), id: input.ids },
    ...(input.pagination ? { pagination: input.pagination } : {}),
  })
  const own = nested ? new Set(await listPartnerPromotionIds(container, partnerId)) : new Set<string>()
  return {
    campaigns: (data || []).map((c: any) => showCampaignIdentifier(partnerId, presentCampaign(c, own))),
    metadata,
  }
}

/** What happens to the coupons of a campaign that is deleted. */
export type CouponsOnDelete = "keep" | "stop"

/**
 * PURE — does this campaign hold its coupons back? Only then does taking a
 * coupon out of it change what a buyer can do. A start date already passed no
 * longer limits anything; an end date does even when passed, because it is
 * what keeps the coupon switched off.
 */
export function campaignLimits(
  campaign: { starts_at?: any; ends_at?: any; budget?: { limit?: any } | null },
  now: Date = new Date()
): boolean {
  if (campaign.ends_at) return true
  if (campaign.starts_at && new Date(campaign.starts_at) > now) return true
  return campaign.budget?.limit !== null && campaign.budget?.limit !== undefined
}

/**
 * Delete a campaign without leaving its coupons pointing at it.
 *
 * Core soft-deletes the campaign and leaves `campaign_id` on every coupon. They
 * keep working, but the budget and dates are gone with the campaign: even a
 * coupon from an ended campaign comes back to life, with no limit. Here they
 * are taken out first, and when the campaign limited them the partner chooses:
 * `keep` them working, or `stop` them (inactive). With no choice given nothing
 * is deleted.
 */
export async function deletePartnerCampaign(
  container: MedusaContainer,
  partnerId: string,
  campaignId: string,
  coupons?: CouponsOnDelete
): Promise<void> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "campaign",
    fields: ["id", "starts_at", "ends_at", "budget.limit", "promotions.id", "promotions.status"],
    filters: { id: campaignId },
  })
  const campaign = data?.[0]
  if (!campaign) throw notFound(campaignId)

  const inside: Array<{ id: string; status: string }> = (campaign.promotions || []).filter(Boolean)
  const ids = inside.map((p) => p.id)
  if (ids.length) {
    const own = new Set(await listPartnerPromotionIds(container, partnerId))
    if (ids.some((id) => !own.has(id))) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "This campaign has a coupon you do not manage, so ask JYT to take it out first."
      )
    }
    const active = inside.filter((p) => p.status === "active").map((p) => p.id)
    if (!coupons && campaignLimits(campaign)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `This campaign's budget or dates limit ${ids.length} coupon(s). Without it they have no limit. Send coupons=keep to keep them working with no limit, or coupons=stop to switch them off.`
      )
    }
    // Off before out: a coupon must never be live and without its limit in between.
    if (coupons === "stop" && active.length) {
      await updatePromotionsWorkflow(container).run({
        input: { promotionsData: active.map((id) => ({ id, status: "inactive" as const })) },
      })
    }
    await addOrRemoveCampaignPromotionsWorkflow(container).run({ input: { id: campaignId, remove: ids } })
  }

  try {
    await deleteCampaignsWorkflow(container).run({ input: { ids: [campaignId] } })
  } catch (e) {
    // The campaign is still there, so its coupons go back under its limits.
    if (ids.length) await addOrRemoveCampaignPromotionsWorkflow(container).run({ input: { id: campaignId, add: ids } })
    throw e
  }
}
