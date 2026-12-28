import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http"
import { MedusaError } from "@medusajs/framework/utils"

import { isWorkOrder } from "./is-work-order"

export const ADMIN_WORK_ORDER_REFUSAL =
  "This is a work order. Core order actions (cancel, complete, fulfil, transfer, credit, edit) do not apply to it: " +
  "they change the order alone and leave its production runs or inventory order open. " +
  "Cancel or change the production run, or the inventory order, instead."

/**
 * The core admin order WRITE routes that must not run on a work order (#2305).
 *
 * Each of these is Medusa's own route. On a work order it writes the mirror
 * order directly and skips the run / inventory-order writers, so the order can
 * read `canceled` while its runs are still open, and payouts (which read the
 * mirror) then drop those runs.
 *
 * `orderIdFrom` says where the order id is: the `:id` param, or the body for
 * `POST /admin/order-edits`.
 *
 * NOT listed, on purpose: reads, `POST /admin/orders/:id` (email / address
 * only), and every custom JYT route. The work-order actions themselves are
 * other routes entirely (`/admin/production-runs/:id/cancel`,
 * `/admin/inventory-orders/:id/cancel`, send-to-partner), and the workflows
 * that edit a work order's lines call core workflows in-process, not over
 * HTTP, so none of them pass through here.
 */
export const ADMIN_CORE_ORDER_WRITE_ROUTES: Array<{
  matcher: string
  orderIdFrom: "param" | "body"
}> = [
  { matcher: "/admin/orders/:id/cancel", orderIdFrom: "param" },
  { matcher: "/admin/orders/:id/complete", orderIdFrom: "param" },
  { matcher: "/admin/orders/:id/fulfillments", orderIdFrom: "param" },
  { matcher: "/admin/orders/:id/fulfillments/:fulfillment_id/cancel", orderIdFrom: "param" },
  { matcher: "/admin/orders/:id/fulfillments/:fulfillment_id/shipments", orderIdFrom: "param" },
  { matcher: "/admin/orders/:id/fulfillments/:fulfillment_id/mark-as-delivered", orderIdFrom: "param" },
  { matcher: "/admin/orders/:id/transfer", orderIdFrom: "param" },
  { matcher: "/admin/orders/:id/credit-lines", orderIdFrom: "param" },
  { matcher: "/admin/order-edits", orderIdFrom: "body" },
]

/** Refuses the request when the order it names is a work order. */
export function refuseWorkOrder(orderIdFrom: "param" | "body" = "param") {
  return async (req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) => {
    try {
      const orderId =
        orderIdFrom === "body"
          ? String(((req as any).body || {}).order_id || "")
          : String(req.params?.id || "")
      if (orderId && (await isWorkOrder(orderId, req.scope))) {
        return next(new MedusaError(MedusaError.Types.NOT_ALLOWED, ADMIN_WORK_ORDER_REFUSAL))
      }
      return next()
    } catch (e) {
      // A guard that cannot read must not wave the write through.
      return next(e as Error)
    }
  }
}
