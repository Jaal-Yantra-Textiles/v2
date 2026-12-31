import { MedusaError } from "@medusajs/framework/utils"

import type {
  CreateShipmentInput,
  Dimensions,
  ShipmentItem,
} from "../../../modules/shipping-providers/provider-interface"

/**
 * Pure mapping from an inventory order onto a carrier `CreateShipmentInput`
 * (#772). The inventory-order analogue of `buildCreateShipmentInput`
 * (workflows/orders/shiprocket-shipment.ts) for the partner stock-movement
 * shipment created on completion.
 *
 * Address semantics: `to` = the inventory order's `shipping_address`
 * (destination warehouse). The ship-from / pickup is a registered carrier
 * pickup referenced by `opts.pickupLocationName` (Shiprocket derives the origin
 * address from it), resolved + auto-registered by the caller. COD vs prepaid
 * follows `metadata.payment_mode` (stock movement is prepaid unless flagged).
 *
 * Pure & exported for unit testing.
 */

export const DEFAULT_INVENTORY_SHIPMENT_WEIGHT_GRAMS = 500

/**
 * Contents line synthesised for a samples/swatch order (#2009).
 *
 * A sample order is created EMPTY on purpose (#2006): the box is ordered before
 * anyone knows what is in it, and the lines are filled in on arrival by
 * `create-sample-material-lines`. That is the right shape for procurement and
 * the wrong shape for a carrier — every carrier wants a contents line to raise a
 * waybill, and `items: []` either 400s on a field the operator never filled in
 * or, worse, books a manifest that describes nothing.
 *
 * The substitution lives HERE, at the carrier boundary, and nowhere else: no
 * placeholder row is written to the order. A real line is not inert —
 * `resolveLineItemDesignId`, production-run creation and the payout path all
 * read lines and would treat a placeholder as goods sold.
 */
export const SAMPLE_SHIPMENT_ITEM_NAME = "Fabric samples / swatches"
export const SAMPLE_SHIPMENT_ITEM_SKU = "SAMPLE-SWATCH"

/**
 * Last-resort nominal per-parcel declared value for a samples shipment, in the
 * order's currency (major units).
 *
 * A sample order's `total_price` is legitimately 0, and 0 is not a legal customs
 * value. The operative figure is the `SAMPLE_SHIPMENT_DECLARED_VALUE` SSM
 * parameter, resolved by the workflow and passed in as
 * `opts.defaultSampleDeclaredValue`; this constant only applies when that is
 * unset, so the two are kept in step deliberately. Set 2026-09-13.
 */
export const DEFAULT_SAMPLE_DECLARED_VALUE = 500

const isSampleOrder = (order: InventoryOrderForShipment): boolean =>
  order.is_sample === true || order.metadata?.is_sample === true

/**
 * Explicit per-call value → the order's own metadata → the deployment default
 * (SSM) → the compiled-in nominal.
 *
 * A per-ORDER value outranks the deployment default: someone who typed a value
 * for this parcel knows more about what is in it than the environment does.
 */
const sampleDeclaredValue = (
  order: InventoryOrderForShipment,
  opts: BuildInventoryShipmentOpts
): number => {
  const candidates = [
    opts.sampleDeclaredValue,
    order.metadata?.declared_value,
    opts.defaultSampleDeclaredValue,
  ]
  for (const c of candidates) {
    const n = Number(c)
    if (Number.isFinite(n) && n > 0) return n
  }
  return DEFAULT_SAMPLE_DECLARED_VALUE
}

/**
 * Normalize a loose L/B/H dimensions payload onto the canonical `Dimensions`
 * shape (`{ length, width, height }`).
 *
 * The API/UI layer speaks Shiprocket's vocabulary — `breadth` — while the
 * provider interface and client use `width` (the client reads
 * `dimensions_cm.width`). Passing `{ length, breadth, height }` straight through
 * meant `width` was undefined and the breadth the operator typed was silently
 * dropped (defaulted to 10cm at the carrier). Map `breadth → width` here so the
 * dimension actually reaches the courier. Only defined values are kept. Pure &
 * exported for unit testing.
 */
export function normalizeDimensionsCm(
  d:
    | { length?: number; width?: number; breadth?: number; height?: number }
    | null
    | undefined
): Dimensions | undefined {
  if (!d) return undefined
  const widthRaw = d.width ?? d.breadth
  const out: Record<string, number> = {}
  if (d.length != null) out.length = Number(d.length)
  if (widthRaw != null) out.width = Number(widthRaw)
  if (d.height != null) out.height = Number(d.height)
  return Object.keys(out).length ? (out as Dimensions) : undefined
}

export type InventoryOrderLineForShipment = {
  id?: string | null
  quantity?: number | null
  price?: number | null
  metadata?: Record<string, any> | null
  // #817 denormalized identity on the line (self-describing colour variants).
  color?: string | null
  material_name?: string | null
  // The linked inventory_item's real SKU, resolved by the caller. This is the
  // stable, unique identity the carrier manifest should key on — the line
  // itself has no sku column.
  sku?: string | null
}

export type InventoryOrderForShipment = {
  id: string
  total_price?: number | null
  metadata?: Record<string, any> | null
  shipping_address?: Record<string, any> | null
  orderlines?: InventoryOrderLineForShipment[] | null
  /**
   * A samples/swatch order (#2006), legitimately created with no lines. The
   * column is authoritative; `metadata.is_sample` is honoured as a fallback
   * because the unified-order mirror carries it there.
   */
  is_sample?: boolean | null
}

export type BuildInventoryShipmentOpts = {
  /** Registered carrier pickup nickname (exact match). "" → client default. */
  pickupLocationName?: string
  /**
   * How many shipments this order already has (cancelled ones included). A
   * rebooking must send the carrier a NEW reference: Delhivery keeps every
   * waybill ever made under an order id and refused a third booking of
   * inv_order_01FAKE0169… with "An internal Error has occurred" (2026-12-12).
   */
  priorShipmentCount?: number
  weightGrams?: number
  dimensionsCm?: Dimensions
  preferredCourierId?: string | number
  /** Seller tax/GST ID to stamp on the label (#348); resolved by the caller. */
  taxId?: string
  /**
   * Restrict items (and quantities) to what was actually delivered in this
   * completion, keyed by order_line_id. When omitted, the full ordered
   * quantity ships.
   */
  deliveredQuantities?: Record<string, number>
  /**
   * Declared value for the synthesised samples line (#2009), in the order's
   * currency. Only consulted when a sample order has no shippable lines.
   */
  sampleDeclaredValue?: number
  /**
   * Deployment-wide fallback declared value, resolved by the caller from the
   * `SAMPLE_SHIPMENT_DECLARED_VALUE` env/SSM parameter. Outranked by both an
   * explicit `sampleDeclaredValue` and the order's `metadata.declared_value`.
   */
  defaultSampleDeclaredValue?: number
  /**
   * Operator-entered declared value for the whole parcel (major units). When
   * set, it replaces the order's total as `sub_total` and the item prices are
   * scaled to add up to it, so every carrier (DTDC reads `sub_total`,
   * Delhivery sums the items) declares the same figure. This is the "lower the
   * value to stay under the e-way bill limit" lever, and it is recorded on the
   * shipment.
   */
  declaredValue?: number
  /** GST e-way bill number (12 digits). Required above EWAY_BILL_THRESHOLD_INR. */
  ewayBill?: string
}

const lineName = (l: InventoryOrderLineForShipment): string => {
  const m = l.metadata || {}
  const base = (m.title ||
    m.name ||
    m.description ||
    l.material_name ||
    // The linked inventory item's own title — before this, a line with no
    // metadata or material name (most lines) went out as "Inventory item".
    (l as any).item_title ||
    m.sku ||
    l.sku ||
    "Inventory item") as string
  // Append the colour so colour variants of one material are distinguishable on
  // the manifest (and don't collapse to the same effective SKU). Skip it when
  // the base already embeds the colour (material_name often does, e.g.
  // "Tangaliya Weave — midnight blue"). (#817)
  const color = l.color ? String(l.color).trim() : ""
  if (!color || base.toLowerCase().includes(color.toLowerCase())) return base
  return `${base} — ${color}`
}

/**
 * The line's effective carrier SKU: the resolved inventory_item SKU → an
 * explicit metadata.sku → undefined (the client then falls back to the name,
 * which carries material + colour so it stays distinct). The #817 model keeps
 * colour at the inventory_item grain, so these SKUs are already unique per
 * colour; any genuine repeat is merged by `buildShiprocketOrderItems`. (#817)
 */
const lineSku = (l: InventoryOrderLineForShipment): string | undefined => {
  const explicit = l.sku || l.metadata?.sku
  return explicit ? String(explicit) : undefined
}

/** Canonical destination-address fields Shiprocket's adhoc order needs. */
const DEST_ADDRESS_KEYS = [
  "first_name",
  "last_name",
  "company",
  "address_1",
  "address_2",
  "city",
  "province",
  "postal_code",
  "country_code",
  "phone",
] as const

const nonEmpty = (v: unknown): boolean =>
  v !== undefined && v !== null && String(v).trim() !== ""

/**
 * Resolve the shipment destination (ship-to) address for an inventory order.
 *
 * The inventory order's free-form `shipping_address` JSON is frequently minimal
 * (often just `{ city, country_code }`), which left Shiprocket's required
 * `billing_address`/pincode/phone empty → "The billing address field is
 * required" (#772). The destination warehouse is the order's linked
 * `to_location` stock location, which carries a proper structured address — so
 * we fill from the stock-location address and let any explicit non-empty
 * `shipping_address` field win on top (contact name/phone the order captured).
 *
 * Pure & exported for unit testing.
 */
export function resolveInventoryDestinationAddress(
  shippingAddress: Record<string, any> | null | undefined,
  stockLocationAddress: Record<string, any> | null | undefined,
  locationName?: string | null
): Record<string, any> {
  const ship = shippingAddress || {}
  const loc = stockLocationAddress || {}
  const out: Record<string, any> = {}
  for (const key of DEST_ADDRESS_KEYS) {
    // stock-location value as the base, overridden by an explicit shipping value
    if (nonEmpty(loc[key])) out[key] = loc[key]
    if (nonEmpty(ship[key])) out[key] = ship[key]
  }
  // Shiprocket needs a customer name; fall back to the warehouse/location name
  // so the label isn't a bare "Warehouse".
  if (!nonEmpty(out.first_name) && !nonEmpty(out.last_name) && nonEmpty(locationName)) {
    out.first_name = locationName
  }
  return out
}

/** The subset Shiprocket rejects the order without. */
export function missingDestinationAddressFields(
  addr: Record<string, any> | null | undefined
): string[] {
  const a = addr || {}
  const required: Array<[string, string]> = [
    ["address_1", "street address"],
    ["city", "city"],
    ["postal_code", "pincode"],
    ["phone", "phone"],
  ]
  return required.filter(([k]) => !nonEmpty(a[k])).map(([, label]) => label)
}

export function buildInventoryOrderShipmentInput(
  order: InventoryOrderForShipment,
  opts: BuildInventoryShipmentOpts = {}
): CreateShipmentInput {
  const addr = order.shipping_address || {}
  const paymentMode: "prepaid" | "cod" =
    order.metadata?.payment_mode === "cod" ? "cod" : "prepaid"

  const lineItems: ShipmentItem[] = (order.orderlines || [])
    .map((l) => {
      const delivered =
        opts.deliveredQuantities && l.id != null
          ? opts.deliveredQuantities[String(l.id)]
          : undefined
      const quantity = Number(delivered ?? l.quantity) || 0
      return {
        name: lineName(l),
        sku: lineSku(l),
        quantity,
        unit_price: Number(l.price) || 0,
      }
    })
    .filter((i) => i.quantity > 0)

  // An empty manifest reaches no carrier intact, so decide here rather than
  // letting `items: []` travel (#2009). Shiprocket's domestic create refuses an
  // empty item array; its INTERNATIONAL builder's missing-HSN guard passes
  // VACUOUSLY on an empty array and posts the order anyway — a call that looks
  // like it worked and describes nothing.
  //
  // A sample order is empty by design and gets a synthesised contents line.
  // Anything else with nothing to ship is an operator error — most often every
  // `deliveredQuantities` entry being 0, which the `quantity > 0` filter above
  // empties just as thoroughly as a lineless order — and must fail loudly.
  const synthesizeSampleLine = !lineItems.length && isSampleOrder(order)
  if (!lineItems.length && !synthesizeSampleLine) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `Inventory order ${order.id} has nothing to ship: no order line has a quantity greater than zero. ` +
        `Add the delivered quantities before creating a shipment.`
    )
  }

  const override = positiveNumber(opts.declaredValue)
  const declaredValue = sampleDeclaredValue(order, {
    ...opts,
    sampleDeclaredValue: override ?? opts.sampleDeclaredValue,
  })
  const builtItems: ShipmentItem[] = synthesizeSampleLine
    ? [
        {
          name: SAMPLE_SHIPMENT_ITEM_NAME,
          sku: SAMPLE_SHIPMENT_ITEM_SKU,
          quantity: 1,
          unit_price: declaredValue,
        },
      ]
    : lineItems

  // A synthesised parcel declares the nominal value, never the order's own 0 —
  // that is what customs reads. Real lines keep the order's recorded total,
  // unless the operator typed a declared value for this parcel.
  const items: ShipmentItem[] =
    override != null && !synthesizeSampleLine
      ? scaleItemsToValue(builtItems, override)
      : builtItems
  const subTotal = synthesizeSampleLine
    ? declaredValue
    : override != null
      ? override
      : order.total_price != null
        ? Number(order.total_price)
        : items.reduce((s, i) => s + i.unit_price * i.quantity, 0)
  const ewayBill = normalizeEwayBill(opts.ewayBill)

  const name =
    [addr.first_name, addr.last_name].filter(Boolean).join(" ") || "Warehouse"

  return {
    reference_id: inventoryShipmentReference(order.id, opts.priorShipmentCount),
    payment_mode: paymentMode,
    cod_amount:
      paymentMode === "cod" ? Number(order.total_price) || subTotal : undefined,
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
    items,
    weight_grams: opts.weightGrams || DEFAULT_INVENTORY_SHIPMENT_WEIGHT_GRAMS,
    dimensions_cm: opts.dimensionsCm,
    sub_total: subTotal,
    preferred_courier_id: opts.preferredCourierId,
    tax_id: opts.taxId,
    ...(ewayBill ? { eway_bill: ewayBill } : {}),
  }
}

const positiveNumber = (v: unknown): number | undefined => {
  if (v === undefined || v === null || v === "") return undefined
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

const round2 = (n: number): number => Math.round(n * 100) / 100

/**
 * Re-price items so Σ unit_price × quantity ≈ `value`, keeping each line's share.
 * Lines with no price share the value per unit. Pure & exported for tests.
 */
/**
 * The reference sent to the carrier: the order id for the first shipment, then
 * `<id>-R2`, `-R3`… for each rebooking, so a carrier that remembers cancelled
 * waybills never sees the same reference twice. Nothing matches tracking back
 * by this reference (tracking goes by AWB).
 */
export function inventoryShipmentReference(orderId: string, priorShipmentCount?: number): string {
  const prior = Math.max(0, Math.floor(Number(priorShipmentCount) || 0))
  return prior > 0 ? `${orderId}-R${prior + 1}` : orderId
}

export function scaleItemsToValue(items: ShipmentItem[], value: number): ShipmentItem[] {
  const sum = items.reduce((s, i) => s + (Number(i.unit_price) || 0) * i.quantity, 0)
  if (sum > 0) {
    const factor = value / sum
    return items.map((i) => ({ ...i, unit_price: round2((Number(i.unit_price) || 0) * factor) }))
  }
  const units = items.reduce((s, i) => s + i.quantity, 0)
  if (units <= 0) return items
  const each = round2(value / units)
  return items.map((i) => ({ ...i, unit_price: each }))
}

/**
 * GST rule: goods worth more than ₹50,000 need an e-way bill to move. Carriers
 * (DTDC, Delhivery) refuse or hold such a parcel without one.
 */
export const EWAY_BILL_THRESHOLD_INR = 50000

/** Strip spaces and dashes people type; "" → undefined. */
export function normalizeEwayBill(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined
  const s = String(v).replace(/[\s-]/g, "")
  return s ? s : undefined
}

/** What the parcel is declared at: the larger of sub_total and Σ items. */
export function shipmentDeclaredValue(input: CreateShipmentInput): number {
  const fromItems = (input.items || []).reduce(
    (s, i) => s + (Number(i.unit_price) || 0) * (Number(i.quantity) || 0),
    0
  )
  return Math.max(Number(input.sub_total) || 0, fromItems)
}

const isDomesticIndia = (country: unknown): boolean => {
  const c = String(country ?? "").trim().toUpperCase()
  return c === "" || c === "IN" || c === "IND" || c === "INDIA"
}

/**
 * Refuse a domestic shipment declared above ₹50,000 that has no valid e-way
 * bill number, and refuse a malformed number at any value. The operator's two
 * ways through: enter the 12-digit number, or lower the declared value.
 */
export function assertEwayBillForShipment(input: CreateShipmentInput): void {
  const eway = normalizeEwayBill(input.eway_bill)
  if (eway && !/^\d{12}$/.test(eway)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `"${input.eway_bill}" is not a valid e-way bill number. It must be 12 digits.`
    )
  }
  if (!isDomesticIndia(input.to?.country)) return
  const value = shipmentDeclaredValue(input)
  if (value > EWAY_BILL_THRESHOLD_INR && !eway) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `This shipment is declared at ₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}, ` +
        `above ₹50,000, so it needs an e-way bill. Enter the 12-digit e-way bill number, ` +
        `or lower the declared value to ₹50,000 or less.`
    )
  }
}
