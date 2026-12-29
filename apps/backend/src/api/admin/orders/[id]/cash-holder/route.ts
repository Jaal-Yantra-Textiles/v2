import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"

import { setCashHolder } from "../../../../../lib/pickup-cash"
import type { AdminOrderCashHolder } from "./validators"

/** Staff say who holds the cash of an order collected at the seller's own place. */
export const POST = async (req: AuthenticatedMedusaRequest<AdminOrderCashHolder>, res: MedusaResponse) => {
  const cash = await setCashHolder(req.scope, {
    order_id: req.params.id,
    held_by: req.validatedBody.held_by,
    actor_id: req.auth_context?.actor_id ?? null,
  })
  res.json({ cash })
}
