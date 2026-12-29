import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { PAYMENT_SCHEDULE_MODULE } from "../modules/payment_schedule"
import { requestedVariantIds, unownedVariantIds } from "./partner-order-edit-variants"
import { listPartnerPromotionIds } from "./partner-promotions"

/**
 * What a partner may put in an order edit or a draft order edit.
 *
 * Core's edit workflows trust their caller: they look a line item, shipping
 * method, variant, coupon or shipping option up by id alone, and some write to
 * it before the edit is confirmed. Behind a partner route every one of those
 * ids has to be proved to belong to this order or this store first.
 */

const missing = (what: string) => new MedusaError(MedusaError.Types.NOT_FOUND, `${what} not found`)
const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message)

const MONEY_KEYS = ["unit_price", "compare_at_unit_price", "custom_amount"] as const

/**
 * PURE — admin's schema takes any number. A negative price or quantity would
 * lower what the buyer owes without being a discount anyone can see, so a
 * partner's edit refuses it. `minQuantity` is 0 where 0 means "take it off".
 */
export function assertEditNumbers(row: Record<string, any> | null | undefined, minQuantity: 0 | "positive"): void {
  for (const key of MONEY_KEYS) {
    const v = row?.[key]
    if (v === undefined || v === null) continue
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw invalid("A price must be 0 or more.")
  }
  const q = row?.quantity
  if (q === undefined || q === null) return
  if (typeof q !== "number" || !Number.isFinite(q) || q < 0 || (minQuantity === "positive" && q === 0)) {
    throw invalid(minQuantity === 0 ? "A quantity must be 0 (remove) or more." : "A quantity must be more than 0.")
  }
}

/** Lines being added: sane numbers, and every variant sold in this store's channel. */
export async function assertAddedItems(
  container: MedusaContainer,
  salesChannelId: string | null | undefined,
  body: { items?: any[] }
): Promise<void> {
  for (const item of body?.items ?? []) assertEditNumbers(item, "positive")
  const ids = requestedVariantIds(body)
  if (!ids.length) return
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_variants",
    fields: ["id", "product.sales_channels.id"],
    filters: { id: ids },
  })
  if (unownedVariantIds(ids, data ?? [], salesChannelId).length) throw missing("Variant")
}

/** A line item or shipping method named in the path must be on this order now. */
export async function assertOnOrder(
  container: MedusaContainer,
  orderId: string,
  target: { itemId: string } | { shippingMethodId: string }
): Promise<void> {
  const [relation, id, label] =
    "itemId" in target
      ? (["items", target.itemId, "Item"] as const)
      : (["shipping_methods", target.shippingMethodId, "Shipping method"] as const)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["id", `${relation}.id`], filters: { id: orderId } })
  if (!(data?.[0]?.[relation] ?? []).some((r: any) => r?.id === id)) throw missing(label)
}

/** Every line named in a body must be on this order now. */
export async function assertItemsOnOrder(container: MedusaContainer, orderId: string, itemIds: string[]): Promise<void> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({ entity: "order", fields: ["id", "items.id"], filters: { id: orderId } })
  const on = new Set((data?.[0]?.items ?? []).map((i: any) => i?.id))
  if (itemIds.some((id) => !on.has(id))) throw missing("Item")
}

/** An action named in the path must be part of this order's OPEN edit. */
export async function assertActionOnOpenEdit(
  container: MedusaContainer,
  orderId: string,
  actionId: string
): Promise<void> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order_change",
    fields: ["id", "actions.id"],
    filters: { order_id: orderId, status: ["pending", "requested"] },
  })
  const open = (data ?? []).flatMap((c: any) => c?.actions ?? [])
  if (!open.some((a: any) => a?.id === actionId)) throw missing("Order edit action")
}

/** Codes a partner may add to a draft: their own coupons only, matched exactly. */
export async function assertOwnPromoCodes(
  container: MedusaContainer,
  partnerId: string,
  codes: string[]
): Promise<void> {
  if (!codes.length) return
  const ids = await listPartnerPromotionIds(container, partnerId)
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = ids.length
    ? await query.graph({ entity: "promotion", fields: ["id", "code"], filters: { id: ids } })
    : { data: [] }
  const own = new Set((data ?? []).map((p: any) => p.code))
  const foreign = codes.find((c) => !own.has(c))
  if (foreign !== undefined) throw missing(`Promotion ${foreign}`)
}

/**
 * An order sold on a deposit has a payment schedule, and confirming an edit
 * moves the order's total but not that schedule: the balance link would then
 * ask for the old amount, and only JYT staff can bring the two back together
 * (`send_order_invoice`). So a partner may not change what is on such an order;
 * undoing a staged change is always allowed.
 */
export async function assertEditKeepsBalance(container: MedusaContainer, orderId: string): Promise<void> {
  const schedules: any = container.resolve(PAYMENT_SCHEDULE_MODULE, { allowUnregistered: true } as any)
  if (!schedules) return
  if (await schedules.findByOrderId(orderId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "This order has a deposit and a balance, and the balance would still ask for the old amount after a change, so ask JYT to edit it."
    )
  }
}
