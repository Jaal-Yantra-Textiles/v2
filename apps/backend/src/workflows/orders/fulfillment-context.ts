import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { createOrderFulfillmentWorkflow } from "@medusajs/medusa/core-flows"

/**
 * #404 / #437 — shared fulfillment plumbing for admin-converted orders.
 *
 * A design order converted via `convert-design-order.ts` is built from
 * TITLE-ONLY line items and is NEVER given a shipping method (the customer
 * never checked out). Medusa core's `createOrderFulfillmentWorkflow` resolves
 * the fulfillment's shipping option as `input.shipping_option_id ??
 * order.shipping_methods[0]?.shipping_option_id` and then reads
 * `shippingOption.provider_id` / `service_zone.fulfillment_set.location.id` off
 * it — so with no shipping method and no explicit option it dereferences a null
 * option and 500s. We therefore resolve a MANUAL shipping option explicitly.
 *
 * Why specifically a MANUAL provider: `createOrderFulfillmentWorkflow` →
 * `createFulfillmentWorkflow` invokes the shipping option's fulfillment-provider
 * `createFulfillment`. The Shiprocket provider's `createFulfillment` CREATES A
 * NEW Shiprocket shipment (service.ts). Creating the plain fulfillment against
 * the manual provider keeps it side-effect-free; carrier data (a fresh AWB, or
 * an existing one) is stamped onto `fulfillment.data` out-of-band afterwards.
 */
export async function resolvePlainFulfillmentContext(
  container: MedusaContainer,
  prefer: { shippingProfileIds?: string[]; locationId?: string } = {}
): Promise<{ shippingOptionId: string; locationId?: string }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: opts } = await query.graph({
    entity: "shipping_options",
    fields: [
      "id",
      "provider_id",
      "shipping_profile_id",
      "service_zone.fulfillment_set.location.id",
    ],
  })
  const isManual = (o: any) =>
    typeof o?.provider_id === "string" && o.provider_id.startsWith("manual")
  const manual = (opts || []).filter(isManual)
  // #2732 Flow B: Medusa refuses a fulfilment whose option's profile is not
  // the order lines' profile (a drop-ship product sits on the supplier's
  // drop-ship profile). Prefer the lines' profile, then the ship-from location.
  const profiles = new Set(prefer.shippingProfileIds ?? [])
  const onProfile = (o: any) => !profiles.size || profiles.has(o.shipping_profile_id)
  const at = (o: any) => o.service_zone?.fulfillment_set?.location?.id
  const chosen =
    manual.find((o: any) => onProfile(o) && prefer.locationId && at(o) === prefer.locationId) ??
    manual.find((o: any) => onProfile(o) && at(o)) ??
    manual.find(onProfile) ??
    manual.find((o: any) => at(o)) ??
    manual[0]
  if (!chosen) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "No manual shipping option is configured, so a fulfillment cannot be created for this order. Create a manual shipping option first."
    )
  }
  return {
    shippingOptionId: chosen.id,
    locationId: chosen.service_zone?.fulfillment_set?.location?.id,
  }
}

/**
 * Reuse the order's existing Shiprocket fulfillment if it already has one; else
 * create a plain (manual) fulfillment for the whole order. Returns the
 * fulfillment id. Used by both the "generate new label" and "attach existing
 * AWB" routes.
 */
export async function ensureOrderFulfillment(
  container: MedusaContainer,
  orderId: string,
  opts?: {
    /**
     * Stock location the fulfillment ships from (#772 core-order half). The
     * manual shipping option is still resolved for provider plumbing, but a
     * caller that knows the true ship-from (the partner label route passes
     * the partner's own location) records IT on the fulfillment instead of
     * whatever location the manual option happens to sit on.
     */
    locationId?: string
    /**
     * #3062 — fulfil ONLY these order lines, as a parcel of its own (a maker
     * ships part of the order, the seller the rest). Never reuses another
     * fulfilment. Throws when none of the lines is left to fulfil.
     */
    itemIds?: string[]
  }
): Promise<string> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: orders } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "items.id",
      // Order line-item `quantity` is computed from raw_quantity and does NOT
      // populate when selected by name; read it off the `detail` relation.
      "items.detail.quantity",
      "items.detail.fulfilled_quantity",
      "items.product_id",
      "fulfillments.id",
      "fulfillments.data",
      "fulfillments.created_at",
      "fulfillments.canceled_at",
    ],
    filters: { id: orderId },
  })
  const order = orders?.[0]
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${orderId} not found`)
  }

  // Reuse an existing fulfillment so a retry (e.g. after a Shiprocket error)
  // doesn't pile up duplicate fulfillments: prefer one already stamped with the
  // Shiprocket carrier, else the most recent non-canceled fulfillment.
  const active = (order.fulfillments || [])
    .filter((f: any) => !f.canceled_at)
    .sort(
      (a: any, b: any) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
  const existing: string | undefined =
    active.find((f: any) => f.data?.carrier === "shiprocket")?.id ?? active[0]?.id
  const only = opts?.itemIds?.length ? new Set(opts.itemIds) : null
  if (existing && !only) {
    return existing
  }

  const items = only
    ? (order.items || [])
        .filter((i: any) => only.has(i.id))
        .map((i: any) => ({
          id: i.id,
          quantity: (Number(i.detail?.quantity ?? i.quantity) || 0) - (Number(i.detail?.fulfilled_quantity) || 0),
        }))
        .filter((i: any) => i.quantity > 0)
    : (order.items || []).map((i: any) => ({
        id: i.id,
        quantity: Number(i.detail?.quantity ?? i.quantity) || 1,
      }))
  if (only && !items.length) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Those items are already fulfilled on this order.")
  }
  const productIds = Array.from(
    new Set(
      (order.items || [])
        .filter((i: any) => !only || only.has(i.id))
        .map((i: any) => i.product_id)
        .filter(Boolean)
    )
  ) as string[]
  let shippingProfileIds: string[] = []
  if (productIds.length) {
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "shipping_profile.id"],
      filters: { id: productIds },
    })
    shippingProfileIds = (products || [])
      .map((p: any) => p?.shipping_profile?.id)
      .filter(Boolean)
  }
  const { shippingOptionId, locationId } = await resolvePlainFulfillmentContext(
    container,
    { shippingProfileIds, locationId: opts?.locationId }
  )

  await createOrderFulfillmentWorkflow(container).run({
    input: {
      order_id: orderId,
      items,
      shipping_option_id: shippingOptionId,
      location_id: opts?.locationId ?? locationId,
      no_notification: true,
    } as any,
  })

  const { data: refetched } = await query.graph({
    entity: "order",
    fields: ["fulfillments.id", "fulfillments.created_at"],
    filters: { id: orderId },
  })
  const fs = (refetched?.[0]?.fulfillments || []) as any[]
  const fulfillmentId = fs
    .slice()
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )[0]?.id

  if (!fulfillmentId) {
    throw new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      "Could not resolve a fulfillment to ship for this order"
    )
  }
  return fulfillmentId
}
