import type {
  CreateShipmentInput,
  Dimensions,
} from "../../../modules/shipping-providers/provider-interface"

/**
 * Courier booking for a MATERIAL transfer (stock we already own moving between
 * two locations), the material twin of the run path in
 * `production-runs/lib/goods-transfer-shipment.ts`.
 *
 * Before this, a material transfer could only be recorded, never booked: a
 * finished shirt with no production run behind it (stock counted in by hand)
 * had no way onto a waybill, so the courier was booked from the carrier's own
 * dashboard and the AWB lived nowhere.
 *
 * PURE, so the decisions (may this hop be booked, what goes on the manifest,
 * does a delivery scan count it in) are testable without a carrier account.
 */

export const DEFAULT_MATERIAL_TRANSFER_WEIGHT_GRAMS = 500

/** Metadata key on the `inventory_shipment` row that opts into auto-receive. */
export const AUTO_RECEIVE_KEY = "auto_receive_on_delivery"

export type TransferForBooking = {
  id: string
  status?: string | null
  production_run_id?: string | null
  inventory_item_id?: string | null
  shipment_id?: string | null
  from_location_id?: string | null
  to_location_id?: string | null
}

/**
 * Why this transfer cannot be booked, or null when it can.
 *
 * 🔴 A transfer that already has a shipment is refused rather than re-booked:
 * a second waybill for the same parcel is a second pickup and a second bill.
 * Re-booking after a cancelled waybill is a new transfer, as on the run path.
 */
export function courierBookingRefusal(
  transfer: TransferForBooking | null,
  id: string
): string | null {
  if (!transfer) return `Material transfer ${id} not found.`
  if (transfer.production_run_id || !transfer.inventory_item_id) {
    return `Transfer ${id} is a production run's output. Book its courier on the run.`
  }
  if (transfer.status === "delivered") {
    return `Transfer ${id} was already received; there is nothing left to ship.`
  }
  if (transfer.status === "cancelled") {
    return `Transfer ${id} is cancelled.`
  }
  if (transfer.shipment_id) {
    return `Transfer ${id} already has a courier booking (${transfer.shipment_id}). Booking again would order a second pickup for the same parcel.`
  }
  if (!transfer.to_location_id || transfer.to_location_id === transfer.from_location_id) {
    return `Transfer ${id} has no separate destination to ship to.`
  }
  return null
}

export type BuildMaterialShipmentOpts = {
  transferId: string
  itemName: string
  sku?: string | null
  quantity: number
  /** Declared value per unit, for the manifest. Not a sale. */
  unitValue?: number
  pickupLocationName: string
  destinationAddress: Record<string, any>
  weightGrams?: number
  dimensionsCm?: Dimensions
  taxId?: string
}

/**
 * The carrier payload. Always prepaid: nobody collects cash for moving our own
 * goods. Cloth quantities can be decimals (metres); a carrier manifest wants
 * whole pieces, so the line carries 1 parcel when the quantity is fractional and
 * names the real amount in the item name instead.
 */
export function buildMaterialTransferShipmentInput(
  opts: BuildMaterialShipmentOpts
): CreateShipmentInput {
  const addr = opts.destinationAddress || {}
  const name =
    [addr.first_name, addr.last_name].filter(Boolean).join(" ") ||
    addr.company ||
    "Warehouse"

  const whole = Number.isInteger(opts.quantity) && opts.quantity > 0
  const pieces = whole ? opts.quantity : 1
  const itemName = whole
    ? opts.itemName
    : `${opts.itemName} (${opts.quantity})`
  const unit = Number(opts.unitValue)
  const unitPrice = Number.isFinite(unit) && unit > 0 ? unit : 0

  return {
    // One carrier reference per transfer row (create/adhoc dedupes on it).
    reference_id: opts.transferId,
    payment_mode: "prepaid",
    pickup_location_name: opts.pickupLocationName || "",
    to: {
      name,
      phone: addr.phone || "",
      email: addr.email || undefined,
      address_1: addr.address_1 || "",
      address_2: addr.address_2 || undefined,
      city: addr.city || "",
      state: addr.province || addr.state || "",
      pincode: addr.postal_code || "",
      country: addr.country_code ? String(addr.country_code).toUpperCase() : "IN",
    },
    items: [
      {
        name: itemName,
        sku: opts.sku || undefined,
        quantity: pieces,
        unit_price: unitPrice,
      },
    ],
    weight_grams: opts.weightGrams || DEFAULT_MATERIAL_TRANSFER_WEIGHT_GRAMS,
    dimensions_cm: opts.dimensionsCm,
    sub_total: unitPrice * pieces,
    tax_id: opts.taxId,
  }
}

/**
 * Does this tracking update count the transfer in?
 *
 * Only when ALL hold:
 *  - the shipment belongs to a goods transfer and was booked with
 *    `auto_receive_on_delivery: true` (an admin choice made at booking, for hops
 *    between our own units, where nobody else's count is being taken on trust);
 *  - the status ADVANCED to `delivered` on this update (a repeat push of the
 *    same scan must not try again).
 *
 * Everything else keeps the default: a carrier's Delivered moves no stock.
 */
export function shouldAutoReceiveTransfer(
  shipmentMetadata: Record<string, any> | null | undefined,
  advanced: boolean,
  nextStatus: string
): string | null {
  if (!advanced || nextStatus !== "delivered") return null
  const meta = shipmentMetadata || {}
  if (meta.context !== "goods_transfer") return null
  if (meta[AUTO_RECEIVE_KEY] !== true) return null
  const id = meta.goods_transfer_id
  return typeof id === "string" && id ? id : null
}
