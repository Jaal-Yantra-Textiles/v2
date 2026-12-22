import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { GET as coreValueOptions } from "@medusajs/medusa/api/admin/promotions/rule-value-options/[rule_type]/[rule_attribute_id]/route"
import { validateRuleType } from "@medusajs/medusa/api/admin/promotions/utils/index"

import { PARTNER_VISIBLE_ATTRIBUTE_IDS, listStoreProductIds } from "../../../../../../lib/partner-promotions"
import { tryGetPartnerSalesChannelId } from "../../../../helpers"

/** Lists that hold no tenant's data: core answers them as it does for the admin. */
const PLATFORM_LISTS = new Set(["country", "currency_code"])

/**
 * GET /partners/promotions/rule-value-options/:rule_type/:rule_attribute_id
 * The choices for one rule picker. Products are the partner's own store's
 * products only; nothing else that belongs to a tenant is offered.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { rule_type: ruleType, rule_attribute_id: attributeId } = req.params
  validateRuleType(ruleType)
  if (!(PARTNER_VISIBLE_ATTRIBUTE_IDS[ruleType] || []).includes(attributeId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `A coupon rule on "${attributeId}" is not available.`)
  }
  if (PLATFORM_LISTS.has(attributeId)) return coreValueOptions(req as any, res as any)

  // product
  const { take = 20, skip = 0 } = (req.queryConfig?.pagination || {}) as any
  const { salesChannelId } = (await tryGetPartnerSalesChannelId(req.auth_context, req.scope)) as any
  const own = [...(await listStoreProductIds(req.scope, salesChannelId || ""))]
  const filters = (req.filterableFields || {}) as any
  const asked = filters.value == null ? null : (Array.isArray(filters.value) ? filters.value : [filters.value]).map(String)
  const ids = asked ? own.filter((id) => asked.includes(id)) : own
  if (!ids.length) return res.json({ values: [], count: 0, offset: skip, limit: take })

  const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data, metadata } = await query.graph({
    entity: "product",
    fields: ["id", "title"],
    filters: { id: ids, ...(filters.q ? { q: filters.q } : {}) },
    pagination: { take, skip, order: { title: "ASC" } },
  })
  res.json({
    values: (data || []).map((p: any) => ({ label: p.title, value: p.id })),
    count: metadata?.count ?? (data || []).length,
    offset: metadata?.skip ?? skip,
    limit: metadata?.take ?? take,
  })
}
