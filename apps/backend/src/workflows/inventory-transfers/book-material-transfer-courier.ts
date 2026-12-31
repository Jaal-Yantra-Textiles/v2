import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { openCourierBooking, transferParcelEnds } from "../../lib/courier-booking/book"
import { indiaPostBooker } from "../../lib/courier-booking/booker"
import { offeredPricePaise, priceParcel } from "../../lib/courier-booking/price"
import { readParcel, readPickupDate } from "../../lib/courier-booking/rules"
import { tellParcelMoved } from "../../lib/parcel-bells"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import { resolveShippingProvider } from "../../modules/shipping-providers/resolver"
import { ensureCarrierPickup } from "../../modules/shipping-providers/carrier-pickups"
import { resolvePlatformTaxIdForCountry } from "../../modules/shipping-providers/seller-tax-id"
import { describeIntlPrereqError } from "../../modules/shipping-providers/shiprocket/client"
import type { Dimensions } from "../../modules/shipping-providers/provider-interface"
import {
  missingDestinationAddressFields,
  normalizeDimensionsCm,
  resolveInventoryDestinationAddress,
} from "../inventory_orders/lib/inventory-order-shipment"
import {
  AUTO_RECEIVE_KEY,
  buildMaterialTransferShipmentInput,
  courierBookingRefusal,
} from "./lib/material-transfer-courier"

/**
 * Book a carrier for a material transfer that is already recorded.
 *
 * Booking is a separate step from recording on purpose: a material transfer is
 * recorded the moment the hand-over is agreed, and the courier is often decided
 * later. Same machinery as a run's transfer (#891): `ensureCarrierPickup` for
 * the origin, the destination location's own address, and an
 * `inventory_shipment` row so the Delhivery poll and the Shiprocket webhook
 * track it with no new routing.
 *
 * `autoReceiveOnDelivery` (default true) lets the carrier's Delivered scan count
 * the transfer in and move the stock. Founder decision 2026-12-18 for hops
 * between our own units. Pass false to keep the default: somebody counts it.
 */
export type BookMaterialTransferCourierInput = {
  transferId: string
  carrier: string
  weightGrams?: number
  dimensionsCm?: (Dimensions & { breadth?: number }) | null
  /** Declared value per unit, for the manifest. */
  declaredUnitValue?: number
  autoReceiveOnDelivery?: boolean
  actingEmail?: string
  /** India Post only. */
  pickupDate?: string
}

export type BookMaterialTransferCourierResult = {
  transfer_id: string
  carrier: string
  awb?: string
  tracking_url?: string
  label_url?: string
  shipment_id?: string
  auto_receive_on_delivery: boolean
  /** India Post: it waits for JYT to approve and confirm. */
  booking_stage?: "waiting_confirm"
}

/**
 * India Post on JYT's contract. Approval, booking and confirm are the same as
 * for every India Post parcel (`lib/courier-booking`). Fabric waits as it is
 * until JYT confirms.
 */
async function sendMaterialByIndiaPost(
  container: MedusaContainer,
  input: BookMaterialTransferCourierInput,
  transfer: any
): Promise<BookMaterialTransferCourierResult> {
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)
  const booker = indiaPostBooker()
  if (!booker) throw new MedusaError(MedusaError.Types.INVALID_DATA, "India Post is switched off. Choose another courier.")
  const parcel = readParcel({ weightGrams: input.weightGrams, dimensionsCm: input.dimensionsCm })
  const pickupDate = readPickupDate(input.pickupDate, booker.pickup, new Date())
  const ends = transferParcelEnds(container, { fromLocationId: transfer.from_location_id, toLocationId: transfer.to_location_id })
  const quotedPaise = offeredPricePaise(await priceParcel(ends, parcel))
  const autoReceive = input.autoReceiveOnDelivery !== false
  const shipment = await service.createInventoryShipments({
    carrier: "india_post",
    pickup_stock_location_id: transfer.from_location_id,
    status: "booking_pending",
    weight_grams: parcel.weightGrams,
    dimensions_cm: parcel.box,
    metadata: { context: "goods_transfer", goods_transfer_id: transfer.id, [AUTO_RECEIVE_KEY]: autoReceive },
  })
  await service.updateGoodsTransfers({ id: transfer.id, shipment_id: shipment.id })
  try {
    await openCourierBooking(
      container,
      {
        shipmentId: shipment.id,
        transferId: transfer.id,
        partnerId: null,
        requestedBy: input.actingEmail ?? null,
        pickupDate,
        quotedPaise,
        cost: { bearer: "jyt", reason: "JYT sends its own material." },
      },
      { booker }
    )
  } catch (e) {
    // Never saved, so nothing was asked of India Post.
    await service.updateInventoryShipments({ id: shipment.id, status: "cancelled" }).catch(() => undefined)
    await service.updateGoodsTransfers({ id: transfer.id, shipment_id: null }).catch(() => undefined)
    throw e
  }
  return {
    transfer_id: transfer.id,
    carrier: "india_post",
    shipment_id: shipment.id,
    auto_receive_on_delivery: autoReceive,
    booking_stage: "waiting_confirm",
  }
}

async function getStockLocation(container: MedusaContainer, id: string): Promise<any | null> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  try {
    const { data } = await query.graph({
      entity: "stock_location",
      fields: ["id", "name", "metadata", "address.*"],
      filters: { id },
    })
    return data?.[0] || null
  } catch {
    return null
  }
}

/** One booking of a transfer at a time: a second press finds the first one. */
export const bookMaterialTransferCourier = (
  container: MedusaContainer,
  input: BookMaterialTransferCourierInput
): Promise<BookMaterialTransferCourierResult> =>
  (container.resolve(Modules.LOCKING) as any).execute(`material-transfer-courier:${input.transferId}`, () => book(container, input), {
    timeout: 30,
  })

async function book(
  container: MedusaContainer,
  input: BookMaterialTransferCourierInput
): Promise<BookMaterialTransferCourierResult> {
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const service: any = container.resolve(FULLFILLED_ORDERS_MODULE)

  const [transfer] = await service.listGoodsTransfers({ id: input.transferId }, { take: 1 })
  const refusal = courierBookingRefusal(transfer ?? null, input.transferId)
  if (refusal) {
    throw new MedusaError(
      transfer ? MedusaError.Types.NOT_ALLOWED : MedusaError.Types.NOT_FOUND,
      refusal
    )
  }

  if (input.carrier === "india_post") return sendMaterialByIndiaPost(container, input, transfer)

  const [fromLocation, toLocation] = await Promise.all([
    getStockLocation(container, transfer.from_location_id),
    getStockLocation(container, transfer.to_location_id),
  ])
  if (!toLocation) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Destination stock location ${transfer.to_location_id} not found`
    )
  }

  const destinationAddress = resolveInventoryDestinationAddress(
    null,
    toLocation.address,
    toLocation.name
  )
  const missing = missingDestinationAddressFields(destinationAddress)
  if (missing.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Destination location "${toLocation.name || transfer.to_location_id}" has an incomplete address (missing ${missing.join(", ")}). Complete it before booking a courier.`
    )
  }

  const provider = await resolveShippingProvider(container, input.carrier)
  if (!provider.createShipment) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${input.carrier} provider does not support shipment creation`
    )
  }

  let pickupLocationName: string
  try {
    pickupLocationName = await ensureCarrierPickup(
      container,
      input.carrier,
      transfer.from_location_id,
      { email: input.actingEmail, metadata: fromLocation?.metadata }
    )
  } catch (e: any) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `The source location "${fromLocation?.name || transfer.from_location_id}" could not be registered as a ${input.carrier} pickup: ${e?.message}`
    )
  }

  // What is in the box, for the manifest.
  let itemName = "Goods"
  let sku: string | null = null
  try {
    const inventory: any = container.resolve(Modules.INVENTORY)
    const item = await inventory.retrieveInventoryItem(transfer.inventory_item_id)
    itemName = String(item?.title || item?.sku || itemName)
    sku = item?.sku ?? null
  } catch {
    /* manifest name only; never block a booking on it */
  }

  const taxId = await resolvePlatformTaxIdForCountry(
    container,
    destinationAddress.country_code || "IN"
  )

  const shipmentInput = buildMaterialTransferShipmentInput({
    transferId: transfer.id,
    itemName,
    sku,
    quantity: Number(transfer.quantity),
    unitValue: input.declaredUnitValue,
    pickupLocationName,
    destinationAddress,
    weightGrams: input.weightGrams,
    dimensionsCm: normalizeDimensionsCm(input.dimensionsCm as any),
    taxId,
  })

  let result
  try {
    result = await provider.createShipment(shipmentInput)
  } catch (e: any) {
    const gate = describeIntlPrereqError({ message: e?.message, fieldErrors: e?.fieldErrors })
    if (gate?.reason === "insufficient_balance") {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, gate.message)
    }
    throw e
  }

  const autoReceive = input.autoReceiveOnDelivery !== false

  // The waybill is real and paid for from here on: persistence failures are
  // logged, never thrown, so the caller still learns the AWB.
  let shipmentId: string | undefined
  try {
    const record = await service.createInventoryShipments({
      carrier: input.carrier,
      awb: result.awb ?? null,
      tracking_number: result.tracking_number ?? null,
      tracking_url: result.tracking_url ?? null,
      label_url: result.label_url ?? null,
      pickup_location_name: pickupLocationName,
      pickup_stock_location_id: transfer.from_location_id,
      status: "created",
      weight_grams: input.weightGrams ?? null,
      dimensions_cm: input.dimensionsCm ?? null,
      provider_refs: result.provider_refs ?? null,
      metadata: {
        context: "goods_transfer",
        goods_transfer_id: transfer.id,
        [AUTO_RECEIVE_KEY]: autoReceive,
      },
    })
    shipmentId = record.id
  } catch (e) {
    logger.error(
      `[material-transfer] ${transfer.id} booked (AWB ${result.awb}) but the shipment row failed to save:`,
      e as Error
    )
  }

  try {
    const line = `Courier: ${input.carrier}${result.awb ? ` AWB ${result.awb}` : ""}${autoReceive ? " (counted in automatically when the carrier marks it delivered)" : ""}.`
    await service.updateGoodsTransfers({
      id: transfer.id,
      shipment_id: shipmentId ?? null,
      status: "in_transit",
      shipped_at: transfer.shipped_at ?? new Date(),
      notes: transfer.notes ? `${String(transfer.notes).trim()}\n${line}` : line,
    })
  } catch (e) {
    logger.error(
      `[material-transfer] ${transfer.id} booked (AWB ${result.awb}) but the transfer row failed to update:`,
      e as Error
    )
  }

  await tellParcelMoved(container, transfer.id, "sent")

  return {
    transfer_id: transfer.id,
    carrier: input.carrier,
    awb: result.awb,
    tracking_url: result.tracking_url,
    label_url: result.label_url,
    shipment_id: shipmentId,
    auto_receive_on_delivery: autoReceive,
  }
}
