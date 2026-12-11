import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { assertStoreOwnsShippingTarget } from "../../../../../../helpers"

/**
 * A zone id in the URL must live inside the fulfillment set named next to it.
 * Pure: the zone row as read from the DB (or undefined when missing).
 */
export const zoneBelongsToFulfillmentSet = (
  zone: { fulfillment_set_id?: string | null; fulfillment_set?: { id?: string | null } | null } | undefined | null,
  fulfillmentSetId: string | undefined | null
): boolean => {
  if (!zone || !fulfillmentSetId) return false
  const setId = zone.fulfillment_set_id ?? zone.fulfillment_set?.id ?? null
  return !!setId && setId === fulfillmentSetId
}

/**
 * Throws NOT_FOUND unless the service zone sits at one of the store's
 * locations AND inside the fulfillment set named in the path.
 */
export const assertStoreOwnsZoneInSet = async (
  store: { default_location_id?: string | null; default_sales_channel_id?: string | null },
  fulfillmentSetId: string,
  serviceZoneId: string,
  container: MedusaContainer
): Promise<void> => {
  await assertStoreOwnsShippingTarget(store, { serviceZoneId }, container)

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "service_zones",
    fields: ["id", "fulfillment_set.id"],
    filters: { id: serviceZoneId },
  })
  if (!zoneBelongsToFulfillmentSet(data?.[0] as any, fulfillmentSetId)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Service zone not found for this store"
    )
  }
}
