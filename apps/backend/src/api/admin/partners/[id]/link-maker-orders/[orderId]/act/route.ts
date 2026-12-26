import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { actOnMakerOrderForStaff } from "../../../../../../../lib/jyt-link-maker-staff"
import { requirePartner } from "../../../../../../../lib/require-partner"
import type { AdminMakerOrderActionBody } from "../../validators"

/**
 * POST /admin/partners/:id/link-maker-orders/:orderId/act — #3062: JYT staff
 * act on one of this seller's maker orders.
 *
 * `accept`, `decline`, `book_label`, `cancel_label`: in the maker's place,
 * when the maker has not answered. `record_return`: the parcel came back.
 * `settle_return`: what the return costs the seller, and whether the maker
 * keeps the pay. Who did it is written on the order.
 */
export const POST = async (req: AuthenticatedMedusaRequest<AdminMakerOrderActionBody>, res: MedusaResponse) => {
  await requirePartner(req.scope, String(req.params.id))
  const order = await actOnMakerOrderForStaff(
    req.scope,
    String(req.params.id),
    String(req.params.orderId),
    req.validatedBody as AdminMakerOrderActionBody,
    String(req.auth_context?.actor_id || "")
  )
  res.json({ order })
}
