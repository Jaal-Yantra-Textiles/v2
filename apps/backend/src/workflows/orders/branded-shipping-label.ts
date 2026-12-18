import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"

import {
  barcodeSpecFor,
  brandedLabelInputFromShipment,
  renderBrandedLabelPdf,
} from "../../lib/shipping-labels/branded-label"
import { resolveOriginAddress } from "../../modules/shipping-providers/origin-address"
import { isInternationalDestination } from "../../modules/shipping-providers/destination"
import { storeLabelPdf } from "../inventory_orders/lib/store-label-pdf"
import {
  buildCreateShipmentInput,
  FulfillmentLine,
  ORDER_SHIPMENT_FIELDS,
  OrderForShipment,
} from "./shiprocket-shipment"

/**
 * Our own label for a shipment that is ALREADY booked (#2900 follow-up): a
 * reprint, or a backfill for shipments booked before every new booking began
 * getting one. Rebuilt from the order with the same builder the booking used,
 * so the address, box contents and COD amount match what the courier got.
 * Weight/box are not stored on the fulfillment, so a reprint omits them.
 */
export async function renderBrandedLabelForFulfillment(
  container: MedusaContainer,
  orderId: string,
  fulfillmentId: string
): Promise<{ bytes: Uint8Array; awb: string; carrier: string }> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "order",
    fields: [...ORDER_SHIPMENT_FIELDS, "fulfillments.canceled_at"],
    filters: { id: orderId },
  })
  const order = data?.[0]
  if (!order) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${orderId} not found`)
  }
  const fulfillment = (order.fulfillments || []).find((f: any) => f.id === fulfillmentId)
  if (!fulfillment) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Fulfillment ${fulfillmentId} not found on order ${orderId}`)
  }
  if (fulfillment.canceled_at) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `Fulfillment ${fulfillmentId} is cancelled`)
  }
  const d = fulfillment.data || {}
  const awb = d.waybill ? String(d.waybill) : ""
  const carrier = String(d.carrier || "").toLowerCase()
  if (!awb) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "This shipment has no live waybill to print")
  }
  if (!barcodeSpecFor(carrier)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `We don't print our own label for ${carrier || "this carrier"} — use the courier's label`
    )
  }

  const shipment = buildCreateShipmentInput(order as OrderForShipment, {
    pickupLocationName: "",
    fulfillmentItems: (fulfillment.items || []) as FulfillmentLine[],
    originAddress: await resolveOriginAddress(container, fulfillment.location_id),
  } as any)
  if (isInternationalDestination(shipment.to.country)) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "International parcels need the courier's own label (customs and routing data)"
    )
  }
  // Weight/box came from the booking request and are not stored; don't print a default.
  const bytes = await renderBrandedLabelPdf(
    brandedLabelInputFromShipment({
      carrier,
      orderRef: order.display_id ? `#${order.display_id}` : String(order.id),
      shipment: { ...(shipment as any), weight_grams: undefined, dimensions_cm: undefined },
      result: { awb, tracking_url: d.tracking_url ?? null, provider_refs: d.provider_refs ?? null },
    })
  )
  return { bytes, awb, carrier }
}

/** Render, store, and record it on the fulfillment as `data.branded_label_url`. */
export async function storeBrandedLabelForFulfillment(
  container: MedusaContainer,
  orderId: string,
  fulfillmentId: string
): Promise<{ branded_label_url: string; awb: string; carrier: string }> {
  const { bytes, awb, carrier } = await renderBrandedLabelForFulfillment(container, orderId, fulfillmentId)
  const safe = awb.replace(/[^A-Za-z0-9_-]/g, "")
  const url = await storeLabelPdf(container, {
    awb,
    base64: Buffer.from(bytes).toString("base64"),
    filename: `label-jyt-${safe}.pdf`,
  })
  const fulfillmentModule: any = container.resolve(Modules.FULFILLMENT)
  // `data` merges on update, so only the one key is sent.
  await fulfillmentModule.updateFulfillment(fulfillmentId, { data: { branded_label_url: url } })
  return { branded_label_url: url, awb, carrier }
}
