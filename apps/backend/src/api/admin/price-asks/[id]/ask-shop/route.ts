import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { askShop } from "../../../../../lib/price-asks/staff"
import type { AdminAskShopReqType } from "../../validators"

/**
 * POST /admin/price-asks/:id/ask-shop — ask the shop for a better price, with
 * JYT's own figure or none. `preview: true` answers with the exact words and
 * whether the figure is the buyer's own, and sends nothing.
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminAskShopReqType>, res: MedusaResponse) => {
  const b = req.validatedBody
  res.json({
    message: await askShop(req.scope, req.params.id, {
      amount: b.amount ?? null,
      basis: b.basis ?? "piece",
      preview: b.preview === true,
      same_as_buyer_ok: b.same_as_buyer_ok === true,
    }),
  })
}
