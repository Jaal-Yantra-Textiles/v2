import {
  AuthenticatedMedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { Modules } from "@medusajs/framework/utils"
import { z } from "zod"

import { withDesignOrderEditLock } from "../../../../../../lib/design-orders/checkout-after-edit"
import { convertDesignOrderToOrder } from "../../../../../../workflows/designs/convert-design-order"

/**
 * POST /admin/designs/orders/:lineItemId/convert
 *
 * #404 (#31) PR-A — convert a design order (a cart with design line items, no
 * backing order yet) into a real, shippable order, admin-side.
 *
 *   payment_mode = "prepaid" (default) → order is marked paid via the system
 *                  payment provider (payment_status=captured).
 *   payment_mode = "cod"               → order is created unpaid; reconciled
 *                  later via Shiprocket remittance (P4).
 *   payment_mode = "deposit"           → only the deposit arrived (bank transfer,
 *                  #2570): captures it (or `amount_received`), leaves the
 *                  balance owed, marks the schedule paid, emails the buyer.
 *
 * Body validated inline (tiny, optional) — mirrors the admin orders LIST route.
 */
const ConvertDesignOrderBody = z.object({
  payment_mode: z.enum(["prepaid", "cod", "deposit"]).optional(),
  /** Deposit mode: what actually arrived. Defaults to the order's deposit. */
  amount_received: z.number().positive().optional(),
})

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
): Promise<void> => {
  const { lineItemId } = req.params
  const { payment_mode, amount_received } = ConvertDesignOrderBody.parse(
    (req.body as Record<string, unknown>) ?? {}
  )

  const convert = () =>
    convertDesignOrderToOrder(req.scope, {
      lineItemId,
      paymentMode: payment_mode,
      amountReceived: amount_received,
      capturedBy: (req as any).auth_context?.actor_id,
    })

  /**
   * Under the design order's edit lock, so a convert and a change to a line's price or
   * quantity cannot interleave: the order is made from the lines as they
   * stand, and the change is either in it or refused. An unknown line has no
   * cart to lock; the convert itself answers 404 for it.
   */
  const [line] = await (req.scope.resolve(Modules.CART) as any)
    .listLineItems({ id: lineItemId }, { select: ["id", "cart_id"] })
    .catch(() => [])
  const result = line?.cart_id
    ? await withDesignOrderEditLock(req.scope, line.cart_id, convert)
    : await convert()

  res.status(200).json({ design_order_conversion: result })
}
