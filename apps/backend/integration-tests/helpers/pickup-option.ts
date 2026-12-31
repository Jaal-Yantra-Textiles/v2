import { Modules } from "@medusajs/framework/utils"
import { createShippingOptionsWorkflow } from "@medusajs/medusa/core-flows"

/**
 * A free "collect in person" option at a stock location, on the manual provider.
 * It serves `productId`'s shipping profile, which drop-ship changes.
 */
export async function createPickupOption(
  container: any,
  locationId: string,
  tag: string,
  productId: string
): Promise<string> {
  const fulfillment: any = container.resolve(Modules.FULFILLMENT)
  const link: any = container.resolve("link")
  const { data } = await container
    .resolve("query")
    .graph({ entity: "product", fields: ["shipping_profile.id"], filters: { id: productId } })
  const shipping_profile_id = data[0].shipping_profile.id
  const set = await fulfillment.createFulfillmentSets({ name: `Pickup ${tag}`, type: "pickup" })
  const zone = await fulfillment.createServiceZones({
    name: `Pickup zone ${tag}`,
    fulfillment_set_id: set.id,
    geo_zones: [{ type: "country", country_code: "in" }],
  })
  await link
    .create({
      [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    })
    .catch(() => {})
  await link.create({
    [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
    [Modules.FULFILLMENT]: { fulfillment_set_id: set.id },
  })
  const { result } = await createShippingOptionsWorkflow(container).run({
    input: [
      {
        name: `Pickup ${tag}`,
        service_zone_id: zone.id,
        shipping_profile_id,
        provider_id: "manual_manual",
        type: { label: "Pickup", description: "Collect in person", code: "pickup" },
        price_type: "flat",
        prices: [{ amount: 0, currency_code: "inr" }],
        rules: [
          { attribute: "enabled_in_store", value: "true", operator: "eq" },
          { attribute: "is_return", value: "false", operator: "eq" },
        ],
      } as any,
    ],
  })
  return (result as any[])[0].id
}
