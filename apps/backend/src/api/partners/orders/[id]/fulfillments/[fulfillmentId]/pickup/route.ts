import { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"
import { assertNotWorkOrder, validatePartnerOrderOwnership } from "../../../../../helpers"
import { persistPickupBookingSafely } from "../../../../../../../lib/persist-pickup-booking"
import { resolveOriginAddress } from "../../../../../../../modules/shipping-providers/origin-address"
import { bookedOverLink } from "../../../../../../../modules/shipping-providers/cod-carrier"
import { partnerAccountIdOf } from "../../../../../../../modules/shipping-providers/partner-shipping-account"
import { resolveShippingProviderForShipment } from "../../../../../../../lib/partner-courier-account"
import {
  isSupportedCarrier,
  shipmentRefFromFulfillment,
} from "../../../../../../../modules/shipping-providers/resolver"

export const POST = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  await validatePartnerOrderOwnership(req.auth_context, req.params.id, req.scope)
  await assertNotWorkOrder(req.params.id, req.scope)

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY)
  const { data: orders } = await query.graph({
    entity: "orders",
    fields: [
      "id",
      "fulfillments.*",
      "fulfillments.labels.*",
      "fulfillments.metadata",
    ],
    filters: { id: req.params.id },
  })

  const order = (orders as any)?.[0]
  const fulfillment = order?.fulfillments?.find(
    (f: any) => f.id === req.params.fulfillmentId
  )

  if (!fulfillment) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Fulfillment not found")
  }

  const carrier = fulfillment.data?.carrier
  if (!isSupportedCarrier(carrier)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Pickup scheduling is not available for this shipment's carrier"
    )
  }

  // Get the stock location to find the registered warehouse name
  const locationId = fulfillment.location_id
  if (!locationId) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "No stock location associated with this fulfillment"
    )
  }

  const { data: locations } = await query.graph({
    entity: "stock_location",
    fields: ["id", "metadata"],
    filters: { id: locationId },
  })

  const location = (locations as any)?.[0]
  const warehouseName =
    // Booked on the partner's own account: the name registered there.
    (partnerAccountIdOf(fulfillment.data) ? fulfillment.data?.pickup_location_name : null) ||
    location?.metadata?.delhivery_warehouse_name ||
    fulfillment.data?.pickup_location_name

  // Delhivery schedules per registered warehouse; aggregators (Shiprocket)
  // schedule per shipment via the ref, so only Delhivery hard-requires a name.
  // A parcel JYT booked over the link: JYT knows where it waits.
  if (carrier === "delhivery" && !warehouseName && !bookedOverLink(fulfillment.data)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "No Delhivery warehouse registered for this location"
    )
  }

  const body = req.body as any
  const pickupDate = body.pickup_date
  const pickupTime = body.pickup_time

  if (!pickupDate || !pickupTime) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "pickup_date and pickup_time are required"
    )
  }

  const provider = await resolveShippingProviderForShipment(req.scope, carrier, fulfillment.data)
  if (!provider.schedulePickup) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Pickup scheduling is not supported by ${carrier}`
    )
  }

  const result = await provider.schedulePickup({
    pickup_location_name: warehouseName,
    pickup_date: pickupDate,
    pickup_time: pickupTime,
    expected_package_count: body.expected_package_count || 1,
    ref: shipmentRefFromFulfillment(fulfillment.data),
    // Blue Dart carries the collection address inline — see SchedulePickupInput.
    from: await resolveOriginAddress(req.scope, locationId),
  })

  const raw = (result.raw as Record<string, any>) || {}
  // `|| result.token` is not cosmetic: Blue Dart returns its handle as
  // `TokenNumber`, so without the fallback this route answered
  // `pickup_id: undefined` for every Blue Dart collection — and the partner UI
  // keys its "pickup booked" block on exactly that field.
  const pickupId = raw.pickup_id || result.token

  const { persisted, record } = await persistPickupBookingSafely(
    req.scope,
    fulfillment.id,
    {
      pickup_id: pickupId,
      pickup_date: pickupDate,
      pickup_time: pickupTime,
      incoming_center_name: raw.incoming_center_name,
      carrier,
    },
    fulfillment.metadata
  )

  res.json({
    pickup_id: pickupId,
    pickup_date: pickupDate,
    pickup_time: pickupTime,
    incoming_center_name: raw.incoming_center_name,
    pickup_persisted: persisted,
    booked_at: record.booked_at,
    ...raw,
  })
}
