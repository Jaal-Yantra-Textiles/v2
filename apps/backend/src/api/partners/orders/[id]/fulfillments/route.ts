import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createOrderFulfillmentWorkflow } from "@medusajs/medusa/core-flows"
import {
  assertNotWorkOrder,
  assertStoreOwnsShippingTarget,
  getPartnerStore,
  validatePartnerOrderOwnership,
} from "../../../helpers"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(req.params.id, req.scope)

  const body = req.body as any

  // The shipping method the partner picked in the form. It was dropped here,
  // so core always used the buyer's option: choosing "self-ship" still booked
  // Delhivery (order #5026, 2026-12-13). Honour it, but only an option of the
  // partner's OWN store; another store's option (or ours) is "not found".
  const shippingOptionId: string | undefined =
    typeof body.shipping_option_id === "string" && body.shipping_option_id ? body.shipping_option_id : undefined
  if (shippingOptionId) {
    // The buyer's own option is always fine (a drop-ship order from the house
    // store carries OUR option, and the form sends it by default).
    const query: any = req.scope.resolve(ContainerRegistrationKeys.QUERY)
    const { data: orders } = await query.graph({
      entity: "order",
      fields: ["id", "shipping_methods.shipping_option_id"],
      filters: { id: req.params.id },
    })
    const ownOptionIds = new Set<string>(
      (orders?.[0]?.shipping_methods ?? []).map((m: any) => m?.shipping_option_id).filter(Boolean)
    )
    if (!ownOptionIds.has(shippingOptionId)) {
      const { store } = await getPartnerStore(req.auth_context, req.scope)
      await assertStoreOwnsShippingTarget(store, { shippingOptionId }, req.scope)
    }
  }

  // One at a time: core checks what is left to send before it writes, so two
  // taps at once made two parcels, each with its own courier booking.
  const { result } = await req.scope.resolve(Modules.LOCKING).execute(
    `order-fulfillment:${req.params.id}`,
    () =>
      createOrderFulfillmentWorkflow(req.scope).run({
        input: {
          order_id: req.params.id,
          items: body.items,
          no_notification: body.no_notification,
          location_id: body.location_id,
          ...(shippingOptionId ? { shipping_option_id: shippingOptionId } : {}),
          metadata: body.metadata,
          additional_data: body.additional_data,
        },
      }),
    { timeout: 30 }
  )

  res.json({ order: result })
}
