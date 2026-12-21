/**
 * @route POST /admin/purchase-bill-materials/:id/settle-cut — cut fabric on cancelled work (#2990)
 * @scope admin
 *
 * Founder 2026-12-21: when work is cancelled and some of the JYT fabric was
 * already cut, the producer pays for the CUT metres only (the line's own unit
 * cost, fee and GST); the uncut rest goes back to JYT as on an untouched
 * cancel. An unpaid line's bill drops and its pay link is replaced; a paid
 * line gets a credit (never a refund); on account, what is owed drops.
 * Freight already billed stays.
 *
 * This runs by itself when a run is cancelled and the consumption logs say
 * what was cut. An admin uses it for a line that was FLAGGED because they do
 * not: `cut_quantity` is what the maker really cut (0 = nothing).
 * `preview: true` writes nothing. Settling twice changes nothing.
 */
import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { z } from "@medusajs/framework/zod"

import { settleCutMaterialLine } from "../../../../../lib/jyt-materials"
import { ORDER_INVENTORY_MODULE } from "../../../../../modules/inventory_orders"
import { payPurchaseBillWorkflow } from "../../../../../workflows/inventory_orders/purchase-bill"
import type { adminMaterialSettleCutSchema } from "../../../material-earmarks/validators"

type Body = z.infer<typeof adminMaterialSettleCutSchema>

export const POST = async (req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) => {
  const body = req.validatedBody
  const out = await settleCutMaterialLine(req.scope, {
    line_id: req.params.id,
    cut_quantity: body.cut_quantity ?? null,
    notes: body.notes ?? null,
    preview: body.preview === true,
    by: (req as any).auth_context?.actor_id ?? null,
  })

  // An unpaid line: the old pay link was switched off; open the one for the
  // new amount now, so the producer never sees a bill with no way to pay it.
  let payLinkReplaced = false
  if (!out.preview && !out.already_settled && out.payment_case === "unpaid" && out.new_amount > 0) {
    try {
      const svc: any = req.scope.resolve(ORDER_INVENTORY_MODULE)
      const bill = await svc.retrievePurchaseBill(out.bill_id)
      await payPurchaseBillWorkflow(req.scope).run({ input: { bill_id: bill.id, buyer_partner_id: bill.buyer_partner_id } })
      payLinkReplaced = true
    } catch (e: any) {
      const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
      logger?.warn?.(`[jyt-material] line=${out.line_id} settled, but the new pay link could not be opened: ${e?.message ?? e}`)
    }
  }
  res.json({ ...out, pay_link_replaced: payLinkReplaced })
}
