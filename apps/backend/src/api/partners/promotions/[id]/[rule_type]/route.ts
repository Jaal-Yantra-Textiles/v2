import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { GET as coreListRules } from "@medusajs/medusa/api/admin/promotions/[id]/[rule_type]/route"

import {
  FENCE_ATTRIBUTE,
  PARTNER_VISIBLE_ATTRIBUTE_IDS,
  assertPartnerOwnsPromotion,
} from "../../../../../lib/partner-promotions"
import { partnerIdOf } from "../../helpers"

/**
 * GET /partners/promotions/:id/:rule_type — the rules on one of the partner's
 * coupons, in the shape the admin screen reads. Core builds the list; the
 * store fence and any attribute a partner is not offered are left out.
 */
export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const { id } = await assertPartnerOwnsPromotion(req.scope, partnerIdOf(req), req.params.id)
  req.params.id = id
  const visible = PARTNER_VISIBLE_ATTRIBUTE_IDS[req.params.rule_type] || []
  const send = res.json.bind(res)
  ;(res as any).json = (body: any) =>
    send({
      ...body,
      rules: (body?.rules || []).filter(
        (r: any) => r?.attribute !== FENCE_ATTRIBUTE && (r?.disguised || visible.includes(r?.id) || visible.includes(attributeId(r)))
      ),
    })
  return coreListRules(req as any, res as any)
}

const ATTRIBUTE_IDS: Record<string, string> = {
  "shipping_address.country_code": "country",
  "items.product.id": "product",
  currency_code: "currency_code",
}
const attributeId = (rule: any): string => ATTRIBUTE_IDS[String(rule?.attribute)] ?? ""
