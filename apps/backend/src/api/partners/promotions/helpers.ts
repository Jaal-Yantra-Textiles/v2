import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError, RuleType } from "@medusajs/framework/utils"
import { batchPromotionRulesWorkflow } from "@medusajs/medusa/core-flows"
import { refetchBatchRules } from "@medusajs/medusa/api/admin/promotions/helpers"

import {
  assertPartnerOwnsPromotion,
  assertPartnerRules,
  assertRuleIdsEditable,
  hideFence,
  listStoreProductIds,
} from "../../../lib/partner-promotions"
import { getPartnerSalesChannelId } from "../helpers"

export const partnerIdOf = (req: AuthenticatedMedusaRequest): string => {
  const id = req.auth_context?.actor_id
  if (!id) throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Partner authentication required")
  return id
}

/** One handler for the three rule lists; `kind` decides what a partner may write. */
export const batchRulesHandler =
  (ruleType: RuleType) => async (req: AuthenticatedMedusaRequest<any>, res: MedusaResponse) => {
    const partnerId = partnerIdOf(req)
    const { id } = await assertPartnerOwnsPromotion(req.scope, partnerId, req.params.id)
    const kind = ruleType === RuleType.RULES ? "rules" : "item"
    const body = (req.validatedBody || {}) as { create?: any[]; update?: any[]; delete?: string[] }

    const ownProducts =
      kind === "item"
        ? await listStoreProductIds(req.scope, (await getPartnerSalesChannelId(req.auth_context, req.scope)).salesChannelId)
        : null
    assertPartnerRules(body.create, kind, ownProducts)
    assertPartnerRules(body.update, kind, ownProducts)

    const touched = [...(body.update || []).map((r) => String(r.id)), ...(body.delete || []).map(String)]
    if (touched.length) {
      const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "promotion",
        fields: [
          "id",
          "rules.id",
          "rules.attribute",
          "application_method.target_rules.id",
          "application_method.target_rules.attribute",
          "application_method.buy_rules.id",
          "application_method.buy_rules.attribute",
        ],
        filters: { id },
      })
      const promo: any = data?.[0] || {}
      const existing =
        ruleType === RuleType.RULES
          ? promo.rules
          : ruleType === RuleType.TARGET_RULES
            ? promo.application_method?.target_rules
            : promo.application_method?.buy_rules
      assertRuleIdsEditable(touched, existing || [], kind)
    }

    const { result } = await batchPromotionRulesWorkflow(req.scope).run({
      input: { id, rule_type: ruleType, create: body.create, update: body.update, delete: body.delete },
    })
    const out: any = await refetchBatchRules(result, req.scope, req.queryConfig.fields)
    res.status(200).json({
      ...out,
      created: hideFence(out?.created),
      updated: hideFence(out?.updated),
    })
  }
