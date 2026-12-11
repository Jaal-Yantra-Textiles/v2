import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { validatePartnerOrderOwnership } from "../../helpers"

/**
 * PURE: which order does `/partners/order-edits/:id` act on?
 *
 * partner-ui passes the ORDER id (as Medusa's admin order-edit routes do).
 * Older callers may pass the order_change id, so an order_change row with that
 * id wins and its `order_id` is used.
 *
 * 🔴 FAIL CLOSED (2026-12-11 audit): before this, a missing order_change row
 * skipped the ownership check entirely and the workflow ran on `:id` anyway —
 * so any partner could edit/confirm/cancel any order by passing its order id.
 * Now: an order_change row without an order resolves to nothing, and a bare
 * `:id` is only accepted when it is shaped like an order id. The caller then
 * ALWAYS validates ownership of whatever this returns.
 */
export const orderIdForOrderEdit = (
  paramId: string | undefined | null,
  orderChange: { order_id?: string | null } | null | undefined
): string | null => {
  if (orderChange) {
    return orderChange.order_id || null
  }
  if (typeof paramId === "string" && paramId.startsWith("order_")) {
    return paramId
  }
  return null
}

/**
 * Resolves the order behind `:id` and proves the partner owns it.
 * Throws NOT_FOUND when nothing resolves or the partner does not own it.
 */
export const resolvePartnerOrderEditOrderId = async (
  authContext: { actor_id?: string | null } | undefined,
  paramId: string,
  container: MedusaContainer
): Promise<string> => {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order_change",
    fields: ["id", "order_id"],
    filters: { id: paramId },
  })
  const orderId = orderIdForOrderEdit(paramId, (data?.[0] as any) ?? null)
  if (!orderId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Order edit not found")
  }
  await validatePartnerOrderOwnership(authContext, orderId, container)
  return orderId
}
