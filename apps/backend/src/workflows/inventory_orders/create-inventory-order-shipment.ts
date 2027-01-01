import { claimShipStart } from "../../lib/purchase-drop"
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import type { IEventBusModuleService } from "@medusajs/types"
import { INVENTORY_SHIPMENT_STATUS_CHANGED_EVENT } from "./sync-inventory-shipment-tracking"
import { ORDER_INVENTORY_MODULE } from "../../modules/inventory_orders"
import { FULLFILLED_ORDERS_MODULE } from "../../modules/fullfilled_orders"
import InventoryOrdersStockLocationsLink from "../../links/inventory-orders-stock-locations"
import { resolveShippingProvider } from "../../modules/shipping-providers/resolver"
import {
  SHIPROCKET_PICKUP_METADATA_KEY,
  registerShiprocketPickup,
} from "../../modules/shipping-providers/pickup-locations"
import { resolvePlatformTaxIdForCountry } from "../../modules/shipping-providers/seller-tax-id"
import { resolvePartnerShipperName } from "../../modules/shipping-providers/shipper-name"
import {
  billingHasPayerTaxId,
  resolveConsigneeGst,
} from "../../modules/shipping-providers/delhivery-b2b/payer-gst"
import { carrierPickupMetadataKey, ensureCarrierPickup } from "../../modules/shipping-providers/carrier-pickups"
import { b2bRoutingEnabled, carrierForB2bCourierId } from "../../modules/shipping-providers/shipment-lane"
import { dtdcB2bServiceForCourierId } from "../../modules/shipping-providers/dtdc-b2b-services"
import { DEFAULT_SHIPMENT_PICKUP_TIME } from "./lib/inventory-shipment-actions"
import { isInlineOriginCarrier } from "./lib/manual-carriers"
import { labelBase64, storeLabelPdf } from "./lib/store-label-pdf"
import { resolveExternalTrackingUrl } from "../orders/external-awb"
import { pickDtdcService } from "./lib/dtdc-service"
import { recordInventoryOrderActivity } from "./lib/record-inventory-order-activity"
import {
  originAddressFromLocation,
  resolveOriginAddress,
} from "../../modules/shipping-providers/origin-address"
import type {
  Dimensions,
  ShipmentResult,
  FreightBillingAddress,
  FreightMode,
  PendingBookingInfo,
} from "../../modules/shipping-providers/provider-interface"
import {
  assertEwayBillForShipment,
  buildInventoryOrderShipmentInput,
  shipmentDeclaredValue,
  missingDestinationAddressFields,
  normalizeDimensionsCm,
  resolveInventoryDestinationAddress,
} from "./lib/inventory-order-shipment"

/**
 * Generate a real carrier shipment (forward → AWB → label) for a partner
 * inventory-order completion and persist the carrier refs onto the inventory
 * order (#772). Opt-in: invoked only when the partner asked to generate a
 * shipment; the legacy free-text `partner_tracking_number` path is untouched
 * otherwise.
 *
 * Pickup bootstrap: the explicit pickup input or the order's from_location is
 * ensured to be a registered carrier pickup via `registerShiprocketPickup`
 * (metadata warehouse key used as-is when present; else lists first, then
 * registers from the location's address). There is NO fallback to another
 * registered pickup — all parties share one Shiprocket account, so that would
 * ship from someone else's warehouse. A clean MedusaError (not a 500) is
 * thrown when no pickup can be resolved so the UI shows an actionable message.
 */

/**
 * Env var holding the deployment's nominal declared value for a samples parcel
 * (#2009). Seeded into SSM at `/jyt/<env>/SAMPLE_SHIPMENT_DECLARED_VALUE` and
 * injected by ECS at task start, so the figure can be changed with a parameter
 * edit plus a service restart rather than a code deploy.
 */
export const SAMPLE_DECLARED_VALUE_ENV = "SAMPLE_SHIPMENT_DECLARED_VALUE"

/** The env value, or undefined when unset, unparseable or not positive. */
export function readEnvDeclaredValue(
  env: NodeJS.ProcessEnv = process.env
): number | undefined {
  const raw = env[SAMPLE_DECLARED_VALUE_ENV]
  if (raw == null || String(raw).trim() === "") return undefined
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

export type CreateInventoryOrderShipmentInput = {
  orderId: string
  /** Defaults to "shiprocket". */
  carrier?: string
  /** Source stock location to ship from; auto-registered as a pickup if new. */
  pickupStockLocationId?: string
  weightGrams?: number
  dimensionsCm?: Dimensions
  preferredCourierId?: string | number
  /** Delivered quantities keyed by order_line_id (restricts shipment items). */
  deliveredQuantities?: Record<string, number>
  /** Acting user's email recorded on a freshly-registered pickup (#427). */
  actingEmail?: string
  /**
   * Requested carrier pickup date ("YYYY-MM-DD"). When set, a pickup is
   * scheduled for that date after the shipment is created; otherwise Shiprocket
   * picks the earliest slot.
   */
  pickupDate?: string
  /** "HH:mm" for the pickup; Delhivery needs one. Defaults to DEFAULT_SHIPMENT_PICKUP_TIME. */
  pickupTime?: string
  /**
   * Declared value for the contents line synthesised when a SAMPLE order has no
   * lines yet (#2009). Falls back to the order's `metadata.declared_value`, then
   * to `DEFAULT_SAMPLE_DECLARED_VALUE`.
   */
  sampleDeclaredValue?: number
  /** Who booked it, for the order timeline. Defaults to "system". */
  actorType?: "admin" | "partner" | "system"
  /** The booking partner, for the timeline row. */
  partnerId?: string
  /**
   * Declared value for this parcel, typed by the admin or partner. Replaces the
   * order total on the label; the way to keep a parcel at or under ₹50,000.
   */
  declaredValue?: number
  /** GST e-way bill number (12 digits). Required above ₹50,000 declared. */
  ewayBill?: string
  /**
   * #2949, Delhivery B2B only. All optional; left out, the parcel is prepaid,
   * the freight comes off our account and there is no insurance. On any other
   * carrier or account the booking is refused, not booked without them.
   */
  /** Collect this amount (₹) from the consignee on delivery. */
  codAmount?: number
  /** "fod": the consignee pays the freight on delivery. "fop": paid at pickup. */
  freightMode?: FreightMode
  /** Who the freight is billed to. Required, complete, with `freightMode`. */
  billingAddress?: FreightBillingAddress
  /** Insure the parcel in transit on its declared value. */
  insurance?: boolean
}

/** `inventory_orders.metadata` key: a carrier booking accepted but not yet confirmed. */
export const PENDING_CARRIER_BOOKING_KEY = "pending_carrier_booking"
/** `stock_location.metadata` key: the location's name on Delhivery's B2B warehouse list. */
export const DELHIVERY_B2B_WAREHOUSE_METADATA_KEY = "delhivery_b2b_warehouse_name"

/** PURE. The order's metadata with the pending-booking marker removed. */
export function withoutPendingBooking(
  metadata: Record<string, any> | null | undefined
): Record<string, any> {
  const { [PENDING_CARRIER_BOOKING_KEY]: _gone, ...rest } = (metadata || {}) as Record<string, any>
  return rest
}

/**
 * PURE. The booking of this order that a carrier accepted earlier but had not
 * confirmed, when it was made on THIS carrier. On another carrier it throws:
 * the earlier booking may still go through, and a second one would be a
 * second parcel to pay for.
 */
export function pendingBookingToResume(
  metadata: Record<string, any> | null | undefined,
  carrier: string
): string | undefined {
  const pending = metadata?.[PENDING_CARRIER_BOOKING_KEY]
  const jobId = String(pending?.job_id ?? "").trim()
  if (!jobId) return undefined
  if (String(pending?.carrier) !== carrier) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `A ${String(pending?.carrier)} booking for this order was accepted but not confirmed yet (job ${jobId}). ` +
        `Book again on ${String(pending?.carrier)} first: that picks the earlier booking up, or clears it if it failed. Nothing was booked.`
    )
  }
  return jobId
}

export async function createInventoryOrderShipment(
  container: MedusaContainer,
  input: CreateInventoryOrderShipmentInput
): Promise<ShipmentResult> {
  // A producer's purchase with no place chosen is never handed to a courier.
  await claimShipStart(container, input.orderId)
  // #2949: a B2B rate row carries its own courier id (`delhivery_b2b`,
  // `dtdc_b2b`). Booking that id books on that carrier, so a screen that only
  // knows "list rates, book the chosen courier_id" lands on the right account.
  const b2bCarrier = b2bRoutingEnabled()
    ? carrierForB2bCourierId(input.preferredCourierId)
    : null
  const carrier = b2bCarrier || input.carrier || "shiprocket"
  // A DTDC B2B service row (`dtdc_b2b_premium`) books that service; the plain
  // `dtdc_b2b` / `delhivery_b2b` ids carry no service of their own.
  const preferredCourierId = b2bCarrier
    ? dtdcB2bServiceForCourierId(input.preferredCourierId)?.service
    : input.preferredCourierId
  const inventoryOrderService: any = container.resolve(ORDER_INVENTORY_MODULE)

  const order = await inventoryOrderService.retrieveInventoryOrder(input.orderId, {
    select: ["id", "total_price", "metadata", "shipping_address", "is_sample"],
    relations: ["orderlines"],
  })
  if (!order) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Inventory order ${input.orderId} not found`
    )
  }

  // The order's from/to stock-location links drive both ends of the shipment:
  // from_location is the pickup (ship-from), to_location the destination.
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  let toLocation: any = null
  let fromLocation: any = null
  try {
    const { data: links } = await query.graph({
      entity: (InventoryOrdersStockLocationsLink as any).entryPoint,
      fields: [
        "to_location",
        "from_location",
        "stock_location.id",
        "stock_location.name",
        "stock_location.metadata",
        "stock_location.address.*",
      ],
      filters: { inventory_orders_id: order.id },
    })
    toLocation = (links || []).find((l: any) => l?.to_location)?.stock_location || null
    fromLocation = (links || []).find((l: any) => l?.from_location)?.stock_location || null
  } catch {
    // best-effort — the guards below produce the actionable errors
  }

  // Pickup = the shipment's true source, never a guess. Priority: explicit
  // input → the order's own from_location. There is deliberately NO
  // any-registered-pickup fallback: all partners share one Shiprocket account,
  // so "first registered pickup" is some OTHER party's warehouse — that
  // fallback is how a partner's shipment got assigned to the wrong warehouse.
  // A from_location whose metadata already carries the Shiprocket warehouse
  // key (shiprocket_pickup_location) is used as-is; otherwise it's registered
  // on the fly (idempotent — the nickname is recorded back on the location's
  // metadata). If neither works this is a 400 with the reason, not a silent
  // wrong-origin shipment. The rates flow (shiprocket-rates.ts) already quotes
  // from the from_location, so quoted origin and real origin agree.
  let pickupLocationName: string | undefined
  const pickupStockLocationId = input.pickupStockLocationId || fromLocation?.id
  // 🔴 The pickup is the CARRIER's registry entry: Delhivery's warehouse name
  // for Delhivery, Shiprocket's nickname for Shiprocket. This used to read and
  // register Shiprocket's for every carrier, so a Delhivery shipment named a
  // warehouse Delhivery may never have heard of (it only worked where the two
  // registries happen to share a name).
  // Freight mode and insurance exist on Delhivery B2B only. On any other
  // courier they would be dropped without a word, so refuse instead.
  if (carrier !== "delhivery" && (input.freightMode || input.insurance === true)) {
    const asked = [
      input.freightMode ? "freight paid by the consignee or at pickup" : "",
      input.insurance === true ? "insurance" : "",
    ].filter(Boolean)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${asked.join(", ")} can only be booked on Delhivery B2B, and this booking is on ${carrier}. Nothing was booked.`
    )
  }
  const usesShiprocketRegistry = !carrierPickupMetadataKey(carrier) || carrier === "shiprocket"
  // #2949: with B2B routing on, a Delhivery inventory order goes on the B2B
  // account, which keeps its OWN warehouse list. The B2B adapter registers the
  // ship-from there itself, so the retail registry is not touched.
  const delhiveryB2b = carrier === "delhivery" && b2bRoutingEnabled()
  if (isInlineOriginCarrier(carrier) || delhiveryB2b) {
    // DTDC / Blue Dart take the ship-from address inline (resolved below), so
    // there is no carrier-side pickup to register — and touching Shiprocket's
    // shared registry for them was a needless call that could fail the booking
    // and recorded a Shiprocket nickname on a DTDC shipment. The record keeps
    // the source location's name for the audit trail.
    const sourceId = input.pickupStockLocationId || fromLocation?.id
    if (sourceId) {
      pickupLocationName =
        (sourceId === fromLocation?.id ? fromLocation?.name : undefined) || sourceId
    }
  } else if (input.pickupStockLocationId) {
    pickupLocationName = usesShiprocketRegistry
      ? (await registerShiprocketPickup(container, input.pickupStockLocationId, {
          email: input.actingEmail,
        })).name
      : await ensureCarrierPickup(container, carrier, input.pickupStockLocationId, {
          email: input.actingEmail,
          metadata: fromLocation?.id === input.pickupStockLocationId ? fromLocation.metadata : null,
        })
  } else if (fromLocation && !usesShiprocketRegistry) {
    try {
      pickupLocationName = await ensureCarrierPickup(container, carrier, fromLocation.id, {
        email: input.actingEmail,
        metadata: fromLocation.metadata,
      })
    } catch (e: any) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `The order's source location "${fromLocation.name || fromLocation.id}" could not be registered as a ${carrier} pickup: ${e?.message}. Complete its address (phone + pincode), then retry.`
      )
    }
  } else if (fromLocation) {
    const recordedNickname = (fromLocation.metadata as any)?.[
      SHIPROCKET_PICKUP_METADATA_KEY
    ] as string | undefined
    if (recordedNickname) {
      // Already registered — the metadata key is the carrier-side warehouse id.
      pickupLocationName = recordedNickname
    } else {
      try {
        const reg = await registerShiprocketPickup(container, fromLocation.id, {
          email: input.actingEmail,
        })
        pickupLocationName = reg.name
      } catch (e: any) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `The order's source location "${fromLocation.name || fromLocation.id}" could not be registered as a carrier pickup: ${e?.message}. Complete its address (phone + pincode) or register it as a Shiprocket pickup, then retry.`
        )
      }
    }
  }
  if (!pickupLocationName) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "The order has no source stock location to pick up from. Set the order's from-location (or pass an explicit pickup location) before generating a shipment."
    )
  }

  const provider = await resolveShippingProvider(container, carrier)
  if (!provider.createShipment) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${carrier} provider does not support shipment creation`
    )
  }

  // Destination (ship-to) address: the order's linked `to_location` stock
  // location is the physical destination and carries a complete structured
  // address; the free-form `shipping_address` JSON is often just
  // `{ city, country_code }`. Fill from the to-location, letting any explicit
  // shipping_address field win, so Shiprocket's required billing fields are
  // populated (#772 — "The billing address field is required").

  const destinationAddress = resolveInventoryDestinationAddress(
    (order as any)?.shipping_address,
    toLocation?.address,
    toLocation?.name
  )

  const missing = missingDestinationAddressFields(destinationAddress)
  if (missing.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Destination address is incomplete (missing ${missing.join(", ")}). ` +
        `Set a complete address on the order's destination stock location, or on the order's shipping address, before generating a shipment.`
    )
  }

  // Resolve each line's real inventory_item SKU (the line itself has no sku
  // column). Without this, no-SKU lines collapse to one repeated fallback and
  // Shiprocket 400s "SKU cannot be repeated"; with it, colour variants carry
  // their true unique SKUs (e.g. OTH-TAN-BLA-001). Best-effort — the builder
  // still distinguishes lines by material_name + colour if this lookup fails.
  let orderlines: any[] = (order as any).orderlines || []
  try {
    const { data: rows } = await query.graph({
      entity: "inventory_orders",
      fields: ["orderlines.id", "orderlines.inventory_items.sku", "orderlines.inventory_items.title"],
      filters: { id: order.id },
    })
    const skuByLine = new Map<string, string>()
    const titleByLine = new Map<string, string>()
    for (const ol of rows?.[0]?.orderlines || []) {
      const item = (ol?.inventory_items || [])[0]
      if (ol?.id && item?.sku) skuByLine.set(String(ol.id), String(item.sku))
      if (ol?.id && item?.title) titleByLine.set(String(ol.id), String(item.title))
    }
    orderlines = orderlines.map((l) => ({
      ...l,
      sku: l.sku ?? skuByLine.get(String(l.id)) ?? null,
      item_title: titleByLine.get(String(l.id)) ?? null,
    }))
  } catch {
    // best-effort — name-based distinctness (material_name + colour) still holds
  }

  const orderForShipment = {
    ...(order as any),
    orderlines,
    shipping_address: destinationAddress,
  }

  const taxId = await resolvePlatformTaxIdForCountry(
    container,
    destinationAddress.country_code || "IN"
  )

  // Earlier shipments (cancelled included) — each rebooking needs a fresh
  // carrier reference. Best-effort: on a read failure the first-booking
  // reference is used, which is what every booking sent before this fix.
  let priorShipmentCount = 0
  try {
    const { data: shipRows } = await query.graph({
      entity: "inventory_orders",
      fields: ["inventory_shipments.id"],
      filters: { id: order.id },
    })
    priorShipmentCount = (shipRows?.[0]?.inventory_shipments || []).filter(Boolean).length
  } catch {
    // keep 0
  }

  const shipmentInput = buildInventoryOrderShipmentInput(orderForShipment as any, {
    pickupLocationName,
    priorShipmentCount,
    weightGrams: input.weightGrams,
    // Map breadth → width so the operator-entered breadth reaches the courier
    // (the client reads dimensions_cm.width); undefined dims still default.
    dimensionsCm: normalizeDimensionsCm(input.dimensionsCm as any),
    // DTDC: B2C SMART EXPRESS (cheapest) unless someone chose a service.
    preferredCourierId: pickDtdcService({
      carrier,
      preferred: preferredCourierId,
    }) as any,
    taxId,
    deliveredQuantities: input.deliveredQuantities,
    sampleDeclaredValue: input.sampleDeclaredValue,
    // The deployment's nominal declared value for a samples parcel (#2009),
    // read here rather than in the pure builder. Unset/garbage → the builder's
    // compiled-in DEFAULT_SAMPLE_DECLARED_VALUE, which is deliberately the same
    // figure; this exists so the number can be changed without a deploy.
    defaultSampleDeclaredValue: readEnvDeclaredValue(),
    declaredValue: input.declaredValue,
    ewayBill: input.ewayBill,
  })
  // Above ₹50,000 the parcel needs an e-way bill (GST). Refuse here, before any
  // carrier booking, with the two ways through: the number, or a lower value.
  // #2949: an inventory order goes on the carrier's B2B account whatever it
  // weighs (once CARRIER_B2B_ROUTING is on). The rate route says the same.
  shipmentInput.shipment_kind = "inventory_order"
  assertEwayBillForShipment(shipmentInput)
  const declaredValueForRecord = shipmentDeclaredValue(shipmentInput)
  // The ship-from address. Shiprocket and Delhivery derive the origin from the
  // registered pickup name, but DTDC and Blue Dart read `from` inline — left
  // empty, DTDC refuses the booking ("Origin Address Line 1 should be present").
  // Same location the pickup was resolved from: explicit input, else the
  // order's own from_location.
  const origin = input.pickupStockLocationId
    ? await resolveOriginAddress(container, input.pickupStockLocationId)
    : originAddressFromLocation(fromLocation)
  if (origin) {
    shipmentInput.from = origin
  }
  // #2949: when the goods leave a partner's own place, the partner is the
  // shipper on a Delhivery B2B booking (not the location's handle).
  const shipperName = await resolvePartnerShipperName(
    container,
    input.pickupStockLocationId || fromLocation?.id
  )
  if (shipperName) {
    shipmentInput.shipper_name = shipperName
  }
  // #2949: collect on delivery, who pays the freight, insurance. The carrier
  // adapter checks them; an account that cannot do them refuses the booking.
  if (input.codAmount != null) {
    shipmentInput.payment_mode = "cod"
    shipmentInput.cod_amount = Number(input.codAmount)
  }
  if (input.freightMode) shipmentInput.freight_mode = input.freightMode
  if (input.billingAddress) shipmentInput.billing_address = { ...input.billingAddress }
  // #2949 / #3027: a to-pay booking ("fod") needs the paying consignee's GST
  // number in the billing address (key `gst_number`), or Delhivery refuses it
  // live. When the operator gave neither a GSTIN nor a PAN, read it from our
  // records: the destination partner's own, or JYT's for our own location.
  // Not found -> refused here with the reason, before anything is booked.
  if (
    input.freightMode === "fod" &&
    shipmentInput.billing_address &&
    !billingHasPayerTaxId(shipmentInput.billing_address)
  ) {
    const payer = await resolveConsigneeGst(container, toLocation)
    if (payer.gst_number === null) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `A to-pay booking (the consignee pays the freight) needs the payer's GST number. ${payer.reason} Nothing was booked.`
      )
    }
    shipmentInput.billing_address.gst_number = payer.gst_number
  }
  if (input.insurance === true) shipmentInput.insurance = true
  // The ship-from's name on Delhivery's B2B warehouse list, once recorded.
  const sourceLocation =
    !input.pickupStockLocationId || input.pickupStockLocationId === fromLocation?.id
      ? fromLocation
      : null
  const recordedB2bWarehouse = String(
    (sourceLocation?.metadata as any)?.[DELHIVERY_B2B_WAREHOUSE_METADATA_KEY] ?? ""
  ).trim()
  if (delhiveryB2b && recordedB2bWarehouse) {
    shipmentInput.b2b_pickup_location_name = recordedB2bWarehouse
  }
  // 🔴 An earlier booking of this order that the carrier accepted but had not
  // confirmed: pick THAT one up. Booking again would be a second parcel.
  const resumeJob = pendingBookingToResume((order as any).metadata, carrier)
  if (resumeJob) shipmentInput.pending_booking_ref = resumeJob

  let result: ShipmentResult
  try {
    result = await provider.createShipment(shipmentInput)
  } catch (e: any) {
    const pending = e?.pending_booking as PendingBookingInfo | undefined
    if (pending?.job_id) {
      // Accepted, not confirmed in time. Remember the job on the order so the
      // next attempt picks it up, and say so.
      await inventoryOrderService.updateInventoryOrders({
        id: order.id,
        metadata: {
          ...((order as any).metadata || {}),
          [PENDING_CARRIER_BOOKING_KEY]: {
            carrier,
            account: pending.account ?? null,
            job_id: pending.job_id,
            reference_id: shipmentInput.reference_id,
            created_at:
              (order as any).metadata?.[PENDING_CARRIER_BOOKING_KEY]?.created_at ??
              new Date().toISOString(),
          },
        },
      })
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${String(e?.message || "The carrier has not confirmed the booking yet.")} ` +
          `The job is saved on this order: booking again on ${carrier} picks it up and does not make a second booking.`
      )
    }
    if (resumeJob) {
      // The earlier booking is settled as failed: forget it, so the next
      // attempt books afresh.
      await inventoryOrderService.updateInventoryOrders({
        id: order.id,
        metadata: withoutPendingBooking((order as any).metadata),
      })
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `The earlier booking (job ${resumeJob}) did not go through: ${String(e?.message || "it failed")} It has been cleared. Book again to make a new one.`
      )
    }
    throw e
  }
  // Record the B2B warehouse name on the location, so the next booking from
  // here skips the registration call. Best-effort.
  const bookedB2bWarehouse = String(result.provider_refs?.b2b_warehouse_name ?? "").trim()
  if (sourceLocation?.id && bookedB2bWarehouse && bookedB2bWarehouse !== recordedB2bWarehouse) {
    try {
      const stockLocationService: any = container.resolve(Modules.STOCK_LOCATION)
      await stockLocationService.updateStockLocations(sourceLocation.id, {
        metadata: {
          ...(sourceLocation.metadata || {}),
          [DELHIVERY_B2B_WAREHOUSE_METADATA_KEY]: bookedB2bWarehouse,
        },
      })
    } catch {
      // the booking stands; the next one registers (or finds) the name again
    }
  }

  // Schedule the carrier pickup for the requested date (best-effort — the
  // shipment already exists; a scheduling hiccup must not fail the whole call).
  let pickup: { scheduled_date?: string; token?: string } | undefined
  // Why a requested pickup did NOT get booked, in the carrier's words. Before
  // this the error was swallowed and the shipment still claimed the date.
  let pickupError: string | undefined
  if (input.pickupDate && provider.schedulePickup) {
    try {
      const scheduled = await provider.schedulePickup({
        pickup_location_name: pickupLocationName,
        ref: { awb: result.awb, provider_refs: result.provider_refs },
        pickup_date: input.pickupDate,
        // Delhivery refuses a pickup without a time; Shiprocket ignores it.
        pickup_time: input.pickupTime || DEFAULT_SHIPMENT_PICKUP_TIME,
        expected_package_count: 1,
        from: shipmentInput.from,
      })
      pickup = {
        scheduled_date: scheduled.scheduled_date ?? input.pickupDate,
        token: scheduled.token,
      }
    } catch (e: any) {
      pickupError = e?.message ? String(e.message) : "The carrier did not accept the pickup."
    }
  }

  // The label, straight away, for carriers whose create call doesn't return one
  // (Delhivery). Its link is signed for 24h, so screens fetch a fresh one via
  // the shipment label route; this copy is for the success screen.
  if (!result.label_url && provider.getLabel && result.awb) {
    try {
      const label = await provider.getLabel({ awb: result.awb, provider_refs: result.provider_refs } as any)
      if (label?.label_url && (label as any).format !== "tracking_page") {
        result.label_url = label.label_url
      } else {
        // DTDC hands the label back as base64 PDF bytes, not a link; it used
        // to be dropped here, leaving the shipment with no label at all.
        const bytes = labelBase64(label)
        if (bytes) {
          result.label_url = await storeLabelPdf(container, { awb: String(result.awb), base64: bytes })
        }
      }
    } catch {
      // the label route can fetch it later
    }
  }

  // Our own public tracking link wins where we keep one: the DTDC plugin
  // (0.3.1) returns dtdc.com/tracking.asp, which 404s (DTDC test, 2026-11-29).
  const trackingUrl =
    resolveExternalTrackingUrl(carrier, String(result.awb || "")) || result.tracking_url || null
  result.tracking_url = trackingUrl ?? undefined

  // Persist the shipment as a first-class record linked to the order, so
  // multiple consignments coexist, the resolved pickup identity is auditable,
  // and both admin/partner UIs can list shipments. Best-effort: the carrier
  // shipment already exists, so a persistence hiccup must not fail the call.
  let shipmentRecordId: string | undefined
  try {
    const fulfilledOrdersService: any = container.resolve(FULLFILLED_ORDERS_MODULE)
    const record = await fulfilledOrdersService.createInventoryShipments({
      carrier,
      awb: result.awb ?? null,
      tracking_number: result.tracking_number ?? null,
      tracking_url: trackingUrl,
      label_url: result.label_url ?? null,
      pickup_location_name: pickupLocationName,
      pickup_stock_location_id: pickupStockLocationId ?? null,
      pickup_scheduled_date: pickup?.scheduled_date ?? null,
      status: pickup ? "pickup_scheduled" : "created",
      weight_grams: input.weightGrams ?? null,
      dimensions_cm: input.dimensionsCm ?? null,
      provider_refs: result.provider_refs ?? null,
      metadata: {
        declared_value: declaredValueForRecord,
        ...(input.declaredValue != null ? { declared_value_entered: true } : {}),
        ...(shipmentInput.eway_bill ? { eway_bill: shipmentInput.eway_bill } : {}),
      },
    })
    shipmentRecordId = record.id
    const remoteLink: any = container.resolve(ContainerRegistrationKeys.LINK)
    await remoteLink.create([
      {
        [ORDER_INVENTORY_MODULE]: { inventory_orders_id: order.id },
        [FULLFILLED_ORDERS_MODULE]: { inventory_shipment_id: record.id },
      },
    ])
    // A pickup was scheduled at creation, so the shipment is born past the
    // webhook's created→pickup_scheduled transition — emit the shipment
    // status-changed event ourselves so the #888 pickup WhatsApp flow tells
    // the partner a courier is coming, regardless of who created the shipment.
    if (pickup) {
      try {
        const eventBus = container.resolve(Modules.EVENT_BUS) as IEventBusModuleService
        await eventBus.emit({
          name: INVENTORY_SHIPMENT_STATUS_CHANGED_EVENT,
          data: {
            id: record.id,
            awb: result.awb ?? null,
            carrier,
            previous_status: "created",
            status: "pickup_scheduled",
            order_id: order.id,
            pickup_scheduled_date: pickup.scheduled_date ?? input.pickupDate ?? null,
          },
        })
      } catch {
        /* best-effort — shipment creation must not fail on event emit */
      }
    }
  } catch (e) {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    logger.error(
      `Failed to persist inventory_shipment record for order ${order.id} (AWB ${result.awb}):`,
      e as Error
    )
  }

  // Timeline. Until now a carrier booking left no entry at all.
  await recordInventoryOrderActivity(container, {
    inventory_order_id: order.id,
    activity_type: "lifecycle_event",
    kind: "shipment_created",
    actor_type: input.actorType ?? "system",
    actor_id: input.actingEmail ?? null,
    partner_id: input.partnerId ?? null,
    summary:
      `${String(carrier).toUpperCase()} shipment booked: AWB ${result.awb ?? "(none)"}` +
      (pickup ? `, pickup ${pickup.scheduled_date ?? "scheduled"}` : "") +
      (pickupError ? ` (pickup not booked: ${pickupError})` : ""),
    payload: {
      shipment_id: shipmentRecordId ?? null,
      awb: result.awb ?? null,
      carrier,
      tracking_url: result.tracking_url ?? null,
      label_url: result.label_url ?? null,
      pickup_location_name: pickupLocationName ?? null,
      pickup_scheduled_date: pickup?.scheduled_date ?? null,
      pickup_error: pickupError ?? null,
      weight_grams: input.weightGrams ?? null,
    },
  })

  // Metadata mirror kept for back-compat readers (older UI surfaces read
  // metadata.shipment; free-text tracking number becomes the real AWB). Spread
  // the existing metadata so the whole blob isn't clobbered (Medusa replaces
  // metadata wholesale).
  await inventoryOrderService.updateInventoryOrders({
    id: order.id,
    metadata: {
      // A booking that was waiting to be confirmed is confirmed now.
      ...withoutPendingBooking((order as any).metadata),
      partner_tracking_number: result.tracking_number || result.awb,
      shipment: {
        carrier,
        awb: result.awb,
        tracking_number: result.tracking_number,
        tracking_url: trackingUrl,
        label_url: result.label_url,
        provider_refs: result.provider_refs,
        pickup_location_name: pickupLocationName,
        declared_value: declaredValueForRecord,
        ...(shipmentInput.eway_bill ? { eway_bill: shipmentInput.eway_bill } : {}),
        ...(shipmentRecordId ? { shipment_id: shipmentRecordId } : {}),
        created_at: new Date().toISOString(),
        ...(pickup ? { pickup } : {}),
      },
    },
  })

  return {
    ...result,
    ...(shipmentRecordId ? { shipment_id: shipmentRecordId } : {}),
    ...(pickup ? { pickup } : {}),
    ...(pickupError ? { pickup_error: pickupError } : {}),
  } as ShipmentResult
}

const createInventoryOrderShipmentStep = createStep(
  "create-inventory-order-shipment",
  async (input: CreateInventoryOrderShipmentInput, { container }) => {
    const result = await createInventoryOrderShipment(container, input)
    return new StepResponse(result)
  }
)

export const createInventoryOrderShipmentWorkflow = createWorkflow(
  "create-inventory-order-shipment",
  (input: CreateInventoryOrderShipmentInput) => {
    const result = createInventoryOrderShipmentStep(input)
    return new WorkflowResponse(result)
  }
)
