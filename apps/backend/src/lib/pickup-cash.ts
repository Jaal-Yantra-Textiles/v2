import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

import partnerStockLocationLink from "../links/partner-stock-location"
import partnerStoresLink from "../links/partner-stores-link"
import { isCodProvider } from "./cod/courier-cod"
import { channelOwner } from "./store-credit/rules"

/**
 * Cash a buyer handed to the SELLER when collecting an order from the seller's
 * own place. JYT never held it, so it is neither paid out nor used to pay a
 * maker (`paymentCollectedBy`).
 *
 * The cash provider (`pp_system_default`) alone says nothing about who has the
 * money. It is also what records:
 *   - courier cash on delivery: the courier collects and remits to JYT;
 *   - a payment staff write down by hand;
 *   - a PayU link the buyer paid to JYT, where the store has no PayU of its own.
 *
 * So the money is the seller's only when the ORDER says so on every count:
 *   - every live payment is on the cash provider, and none of them is a PayU
 *     link (`payments.metadata.external_payment`, `captures.created_by`);
 *   - every shipping method the buyer chose is a pickup option. One courier
 *     method makes it a delivery. `payment_mode` is not read: a buyer can put
 *     "cod" on a cart, and a pickup order is never courier cash;
 *   - that pickup point is a location of the partner whose store sold it.
 *     JYT's own pickup points can show on a partner's store, and the cash
 *     taken there is JYT's.
 */

/** Set on a payment that records a PayU link JYT was paid through. Server code only. */
export const EXTERNAL_PAYMENT_KEY = "external_payment"
/** `captured_by` of a balance that was paid through a PayU link. */
export const PAYU_LINK_CAPTURED_BY = "payu_link"

const ORDER_FIELDS = [
  "id",
  "sales_channel_id",
  "payment_collections.payments.provider_id",
  "payment_collections.payments.metadata",
  "payment_collections.payments.canceled_at",
  "payment_collections.payments.captures.created_by",
  "shipping_methods.id",
  "shipping_methods.shipping_option_id",
  "fulfillments.location_id",
  "fulfillments.canceled_at",
]

/** PURE: every live payment on the order is cash somebody took by hand. */
export function isHandCash(order: any): boolean {
  const live = (order?.payment_collections || [])
    .flatMap((pc: any) => pc?.payments || [])
    .filter((p: any) => p && !p.canceled_at)
  return (
    live.length > 0 &&
    live.every(
      (p: any) =>
        isCodProvider(p.provider_id) &&
        !p.metadata?.[EXTERNAL_PAYMENT_KEY] &&
        !(p.captures || []).some((c: any) => c?.created_by === PAYU_LINK_CAPTURED_BY)
    )
  )
}

/**
 * PURE: the shipping options the buyer chose. `laterMethodIds` are the methods
 * a return, claim or exchange added afterwards.
 */
export function chosenOptionIds(order: any, laterMethodIds: Set<string>): Array<string | null> {
  return (order?.shipping_methods || [])
    .filter((m: any) => m && !laterMethodIds.has(String(m.id)))
    .map((m: any) => m.shipping_option_id ?? null)
}

export type PickupOption = { is_pickup: boolean; location_ids: string[] }

/** PURE: was this order's cash taken at one of the seller's own places? */
export function isCashAtSellerPickup(
  order: any,
  options: Map<string, PickupOption>,
  sellerLocations: Set<string>,
  laterMethodIds: Set<string> = new Set()
): boolean {
  if (!isHandCash(order)) return false
  const chosen = chosenOptionIds(order, laterMethodIds).map((id) => (id ? options.get(id) : undefined))
  if (!chosen.length || !chosen.every((o) => o?.is_pickup)) return false
  // A pickup point removed since has lost its location; the handover itself still names it.
  const handedOverAt = (order.fulfillments || [])
    .filter((f: any) => f && !f.canceled_at && f.location_id)
    .map((f: any) => String(f.location_id))
  return chosen.every((o) => {
    const at = o!.location_ids.length ? o!.location_ids : handedOverAt
    return at.length > 0 && at.every((id: string) => sellerLocations.has(id))
  })
}

/** Which of these orders were paid in cash at the seller's own pickup point. */
export async function ordersPaidAtSellerPickup(container: MedusaContainer, orderIds: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  const ids = [...new Set(orderIds.filter(Boolean))]
  if (!ids.length) return out
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data } = await query.graph({ entity: "order", fields: ORDER_FIELDS, filters: { id: ids } })
  const orders = (data || []).filter((o: any) => o?.sales_channel_id && isHandCash(o))
  if (!orders.length) return out
  // Read from the order's own rows: `shipping_methods.detail` comes back without these ids.
  const rows: any[] = await (container.resolve(Modules.ORDER) as any).listOrderShippings(
    { order_id: orders.map((o: any) => o.id) },
    { select: ["id", "shipping_method_id", "return_id", "claim_id", "exchange_id"], take: null }
  )
  const later = new Set<string>(
    rows.filter((r) => r.return_id || r.claim_id || r.exchange_id).map((r) => String(r.shipping_method_id))
  )
  const optionIds = [...new Set(orders.flatMap((o: any) => chosenOptionIds(o, later)).filter(Boolean))] as string[]
  if (!optionIds.length) return out

  // Removed options too: the order was still collected in person.
  const found: any[] = await (container.resolve(Modules.FULFILLMENT) as any).listShippingOptions(
    { id: optionIds },
    { relations: ["service_zone", "service_zone.fulfillment_set"], withDeleted: true, take: null }
  )
  const setOf = (o: any) => o?.service_zone?.fulfillment_set
  const setIds = [...new Set(found.filter((o) => setOf(o)?.type === "pickup").map((o) => String(setOf(o).id)))]
  if (!setIds.length) return out
  const { data: placed } = await query.graph({
    entity: "location_fulfillment_set",
    fields: ["stock_location_id", "fulfillment_set_id"],
    filters: { fulfillment_set_id: setIds },
  })
  const options = new Map<string, PickupOption>(
    found.map((o) => [
      String(o.id),
      {
        is_pickup: setOf(o)?.type === "pickup",
        location_ids: (placed || [])
          .filter((l: any) => l.fulfillment_set_id === setOf(o)?.id)
          .map((l: any) => String(l.stock_location_id)),
      },
    ])
  )

  // Whose store sold it, and where that partner's places are.
  const channels = [...new Set(orders.map((o: any) => String(o.sales_channel_id)))] as string[]
  const { data: stores } = await query.graph({
    entity: "store",
    fields: ["id", "default_sales_channel_id", "default_location_id"],
    filters: { default_sales_channel_id: channels },
  })
  if (!stores?.length) return out
  const { data: links } = await query.graph({
    entity: partnerStoresLink.entryPoint,
    fields: ["partner_id", "store_id"],
    filters: { store_id: stores.map((s: any) => s.id) },
  })
  const sellerOf = new Map<string, string>()
  for (const channel of channels) {
    const owner = channelOwner(
      stores.filter((s: any) => s.default_sales_channel_id === channel).map((s: any) => s.id),
      links || []
    )
    if (owner.kind === "partner") sellerOf.set(channel, owner.partnerId)
  }
  if (!sellerOf.size) return out

  const { data: held } = await query.graph({
    entity: partnerStockLocationLink.entryPoint,
    fields: ["partner_id", "stock_location_id"],
    filters: { partner_id: [...new Set(sellerOf.values())] },
  })
  const core = await coreLocationIds(container)
  for (const order of orders) {
    const seller = sellerOf.get(String(order.sales_channel_id))
    if (!seller) continue
    const places = new Set<string>([
      ...(held || []).filter((l: any) => l.partner_id === seller).map((l: any) => String(l.stock_location_id)),
      ...stores
        .filter((s: any) => s.default_sales_channel_id === order.sales_channel_id && s.default_location_id)
        .map((s: any) => String(s.default_location_id)),
    ])
    for (const id of core) places.delete(id)
    if (isCashAtSellerPickup(order, options, places, later)) out.add(String(order.id))
  }
  return out
}

/** JYT's own warehouses: never a partner's place, even when linked by mistake. */
async function coreLocationIds(container: MedusaContainer): Promise<string[]> {
  const svc: any = container.resolve("location_ownership", { allowUnregistered: true } as any)
  if (!svc) return []
  const rows: any[] = await svc.listLocationOwnerships({ is_core: true }, { take: null })
  return (rows || []).map((r) => String(r.stock_location_id))
}
