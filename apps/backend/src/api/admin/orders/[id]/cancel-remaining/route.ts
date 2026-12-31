import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { cancelOrderRemaining } from "../../../../../lib/payments/cancel-remaining"

/**
 * POST /admin/orders/:id/cancel-remaining  { reason, preview?, confirm? }
 *
 * #5016 — the buyer keeps what was made and the rest is cancelled: the deposit
 * schedule's balance becomes `waived`, so nothing asks for it again. Usually
 * after the buyer pressed "Cancel the rest" on their approval page.
 *
 * `preview: true` plans and writes nothing. A real run needs `confirm: true`:
 * it gives up money the order was priced at. Validated here (and by the pure
 * planner), so no middleware matcher binds it.
 */
export const POST = async (req: AuthenticatedMedusaRequest, res: MedusaResponse) => {
  const body = (req.body ?? {}) as { reason?: unknown; preview?: unknown; confirm?: unknown }
  const preview = body.preview === true
  if (!preview && body.confirm !== true) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Stopping the remaining balance gives up money owed on this order. Run with preview:true first, then pass confirm:true."
    )
  }

  const result = await cancelOrderRemaining(req.scope, {
    order_id: req.params.id,
    reason: body.reason,
    actor: req.auth_context?.actor_id ?? null,
    preview,
  })
  return res.json(result)
}
