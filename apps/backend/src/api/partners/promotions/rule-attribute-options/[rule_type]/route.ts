import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { getRuleAttributesMap, validateRuleType } from "@medusajs/medusa/api/admin/promotions/utils/index"

import { PARTNER_VISIBLE_ATTRIBUTE_IDS } from "../../../../../lib/partner-promotions"

/** GET /partners/promotions/rule-attribute-options/:rule_type — what a partner may build a rule on. */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const ruleType = req.params.rule_type
  validateRuleType(ruleType)
  const all =
    (getRuleAttributesMap({
      promotionType: req.query.promotion_type as any,
      applicationMethodType: req.query.application_method_type as any,
      applicationMethodTargetType: req.query.application_method_target_type as any,
    }) as any)[ruleType] || []
  const visible = PARTNER_VISIBLE_ATTRIBUTE_IDS[ruleType] || []
  res.json({ attributes: all.filter((a: any) => visible.includes(a.id)) })
}
