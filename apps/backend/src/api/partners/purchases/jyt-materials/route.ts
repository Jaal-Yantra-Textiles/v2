/**
 * @route GET /partners/purchases/jyt-materials — what JYT itself offers this producer (#2990)
 * @scope partner (producer plan only)
 *
 * JYT as one more supplier in "Buy materials": raw materials with a unit cost
 * at a JYT warehouse, plus JYT fabric already at a maker's warehouse and held
 * for this producer. A material with no unit cost is not offered.
 *
 * A separate list on purpose: the shipped apps decode every row of
 * `/partners/purchases/materials`, and a JYT row cannot be ordered through
 * `POST /partners/purchases` — it is attached to a design instead
 * (`POST /partners/designs/:id/jyt-materials`).
 *
 * `ask` lists JYT fabrics with none free or no price yet: these can only be
 * asked for (`POST /partners/purchases/jyt-asks`).
 *
 * Success: 200 -> { materials, ask, count, available, reason, fee_bps, gst_bps, on_account }
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { listJytAskMaterials, listJytMaterials, onAccountOutstanding } from "../../../../lib/jyt-materials"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "../../../../lib/partner-plan-features"
import {
  JYT_MATERIAL_CURRENCY,
  NOT_INR_MESSAGE,
  jytMaterialConfig,
  producerCurrency,
} from "../../../../modules/inventory_orders/lib/jyt-material"
import { getPartnerFromAuthContext } from "../../helpers"

export const GET = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const partner = await getPartnerFromAuthContext(req.auth_context, req.scope)
  if (!partner) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "No partner associated with this account")
  }
  const cfg = jytMaterialConfig()
  const base = { fee_bps: cfg.fee_bps, gst_bps: cfg.gst_bps, hold_days: cfg.hold_days }
  if (!(await partnerHasPlanFeature(req.scope, partner.id, PLAN_FEATURE_PRODUCER))) {
    return res.json({ ...base, materials: [], ask: [], count: 0, available: false, reason: "Buying materials from JYT is part of the producer plan.", on_account: null })
  }
  // v1: India and INR only.
  if (producerCurrency(partner) !== JYT_MATERIAL_CURRENCY) {
    return res.json({ ...base, materials: [], ask: [], count: 0, available: false, reason: NOT_INR_MESSAGE, on_account: null })
  }
  const materials = await listJytMaterials(req.scope, partner.id)
  const enabled = !!(partner as any).materials_on_account
  const limit = (partner as any).materials_on_account_limit
  res.json({
    ...base,
    materials,
    ask: await listJytAskMaterials(req.scope, materials),
    count: materials.length,
    available: true,
    reason: null,
    on_account: enabled
      ? {
          enabled: true,
          /** Staff chose no limit on purpose. `limit: null` without it = not set yet (refused). */
          unlimited: (partner as any).materials_on_account_unlimited === true,
          limit: limit == null ? null : Number(limit),
          outstanding: await onAccountOutstanding(req.scope, partner.id),
        }
      : null,
  })
}
