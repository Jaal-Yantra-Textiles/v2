import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { sendDesignOrderToBuyer } from "../../../../../../lib/design-orders/send-design-order"
import type { SendDesignOrder } from "./validators"

/**
 * POST /admin/designs/orders/:lineItemId/send
 *
 * Send a design order to its buyer: the current lines with their quantities,
 * the total, what is due now, and the checkout link (with a PayU link for an
 * INR order). `:lineItemId` is any line of the order — it names the cart.
 *
 * Body: `{ preview?: boolean, to_email?: string }` — see the validator.
 * The rules live in `decideSend`.
 */
export async function POST(
  req: AuthenticatedMedusaRequest<SendDesignOrder>,
  res: MedusaResponse
): Promise<void> {
  const logger: any = req.scope.resolve(ContainerRegistrationKeys.LOGGER)
  const body = (req.validatedBody ?? {}) as SendDesignOrder
  try {
    const result = await sendDesignOrderToBuyer(req.scope, {
      lineItemId: req.params.lineItemId,
      preview: body.preview === true,
      toEmail: body.to_email,
      actorId: (req as any).auth_context?.actor_id ?? null,
    })
    if (!result.ok) {
      res.status(result.status).json({ reason: result.reason, message: result.message })
      return
    }
    const { ok: _ok, ...design_order_send } = result
    res.status(200).json({ design_order_send })
  } catch (e: any) {
    logger?.error?.(
      `[admin] sending design order ${req.params.lineItemId} failed: ${e?.message ?? e}`
    )
    res.status(500).json({ message: "Failed to send this design order." })
  }
}
