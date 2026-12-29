import {
  ContainerRegistrationKeys,
  MedusaError,
} from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"
import { resolveOrderShipFromLocation } from "../../modules/shipping-providers/order-partner-origin"
import { resolveShippingProviderForOrder } from "../../lib/partner-courier-account"
import { isInternationalDestination } from "../../modules/shipping-providers/destination"
import { SHIPROCKET_PICKUP_METADATA_KEY } from "../../modules/shipping-providers/pickup-locations"
import { buildShipmentLaneBlock, ShipmentLaneBlock, wantsLaneBlock } from "../../lib/carrier-b2b-options"
import type {
  Dimensions,
  PickupLocation,
  RateOption,
} from "../../modules/shipping-providers/provider-interface"

/**
 * #641 — surface Shiprocket courier options (rate / ETA / recommended) for an
 * order so admin/partner can CHOOSE a courier before generating the label.
 * Wraps `ShiprocketClient.getRates` (`/courier/serviceability/`) using the
 * order's registered pickup pincode (origin) + the shipping address pincode
 * (destination) + a package weight. The chosen `courier_id` then threads into
 * `POST .../shiprocket-label` via `preferredCourierId`.
 */

const DEFAULT_WEIGHT_GRAMS = 500

/**
 * Pick which registered pickup to quote FROM. Prefer the pickup whose nickname
 * matches the order's fulfillment stock-location (so the quoted origin matches
 * where the label will actually ship from); otherwise fall back to the
 * shippable-first heuristic the label flow uses (#638). Pure — unit-tested.
 */
export function pickRatesPickup(
  pickups: PickupLocation[] | undefined | null,
  preferredName?: string | null
): PickupLocation | undefined {
  if (!pickups?.length) return undefined
  if (preferredName) {
    const match = pickups.find((p) => p.name === preferredName)
    if (match) return match
  }
  return pickups.find((p) => p.shippable) ?? pickups[0]
}

export type ShiprocketRatesInput = {
  orderId: string
  /** Defaults to "shiprocket". */
  carrier?: string
  weightGrams?: number
  /**
   * Parcel dimensions. Forwarded to the carrier because a cross-border quote is
   * priced on VOLUMETRIC weight, and the size also filters which couriers will
   * accept the parcel — so a quote without them can be both too cheap and list
   * couriers that would refuse the job. The Carrier step already collects these
   * (#1213), so the estimate can match the parcel that actually ships.
   */
  dimensionsCm?: Dimensions
  /**
   * #2949, opt-in (`?include_lane=1`): also return the lane (B2C / B2B) and,
   * above the B2B threshold, the B2B courier options. Domestic only. Without
   * it the response is exactly what it has always been.
   */
  includeLane?: boolean
}

export type ShiprocketRatesResult = {
  origin_pincode: string
  destination_pincode: string
  weight_grams: number
  /** Echoed back so the UI can show what the quote was actually priced on. */
  dimensions_cm?: Dimensions
  cod: boolean
  rates: RateOption[]
  /** Destination country (ISO-2). Present so the UI can label the quote. */
  destination_country?: string
  /** True when quoted through the carrier's cross-border product. */
  international?: boolean
  /** Priced on the partner's own courier account. */
  own_account?: boolean
  /** Only with `includeLane`, domestic. */
  lane?: ShipmentLaneBlock["lane"]
  b2b_options?: ShipmentLaneBlock["b2b_options"]
}

export async function getShiprocketRatesForOrder(
  container: MedusaContainer,
  input: ShiprocketRatesInput
): Promise<ShiprocketRatesResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)

  const { data: orders } = await query.graph({
    entity: "order",
    fields: [
      "id",
      "sales_channel_id",
      "metadata",
      "shipping_address.postal_code",
      "shipping_address.country_code",
      // Same fallback source the label flow walks (#1212): the postal code can
      // land on the billing address instead, and quoting must not fail on a
      // field the label call would have found.
      "billing_address.postal_code",
      "billing_address.country_code",
      "fulfillments.location_id",
    ],
    filters: { id: input.orderId },
  })
  const order = orders?.[0]
  if (!order) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Order ${input.orderId} not found`
    )
  }

  const destinationPincode = String(
    order.shipping_address?.postal_code ||
      order.billing_address?.postal_code ||
      ""
  ).trim()
  const destinationCountry = String(
    order.shipping_address?.country_code ||
      order.billing_address?.country_code ||
      ""
  )
    .trim()
    .toUpperCase()
  const international = isInternationalDestination(destinationCountry)

  // A cross-border quote is priced on destination COUNTRY + weight, not on a
  // postcode, so a missing pincode must not block it — international couriers
  // quote fine without one (and the label flow validates it separately, where it
  // actually matters). Domestic serviceability genuinely needs the pincode.
  if (!destinationPincode && !international) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Order has no shipping-address pincode to quote a delivery rate against."
    )
  }

  // Preferred pickup nickname: the order's fulfillment stock-location Shiprocket
  // nickname, if any (mirrors the label flow's pickup resolution).
  let preferredNickname: string | undefined
  const locationId = (order.fulfillments || []).find(
    (f: any) => f?.location_id
  )?.location_id
  if (locationId) {
    const { data: locs } = await query.graph({
      entity: "stock_location",
      fields: ["id", "metadata"],
      filters: { id: locationId },
    })
    preferredNickname = (locs?.[0]?.metadata as any)?.[
      SHIPROCKET_PICKUP_METADATA_KEY
    ]
  }

  const carrier = input.carrier || "shiprocket"
  // Quoted on the account the label will be booked on.
  const { provider, account: ownAccount, link } = await resolveShippingProviderForOrder(container, {
    carrier,
    order,
    locationId,
  })
  if (!provider.getRates) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${carrier} provider does not support rate quotes`
    )
  }

  /*
   * 🔴 The origin is only fetched for carriers that RATE on one.
   *
   * `listPickupLocations` is declared optional on the interface — "not every
   * carrier exposes a list API" — and this workflow required it anyway, for the
   * single purpose of deriving `originPincode`. That made an optional method
   * mandatory, and refused ShipGlobal with "does not support rate quotes" when
   * what it actually lacks is a concept it does not use: `/rates/calculate`
   * takes `country_iso_code_2` + `postcode` and nothing about the origin,
   * because the origin is ShipGlobal's own hub. The same carrier priced the
   * same lane at checkout the whole time, through `calculatePrice`, which has
   * always passed `origin_pincode: ""`.
   *
   * The opt-out is DECLARED by the provider (`ratesNeedOriginPincode: false`),
   * not inferred from a missing method — a lane-rating carrier that simply has
   * not implemented the list yet must fail loudly rather than quietly quote
   * from an empty origin.
   */
  const needsOrigin = provider.ratesNeedOriginPincode !== false
  let originPincode = ""

  if (needsOrigin && ownAccount) {
    // The partner's own account has no pickup list to read: the PIN is the
    // one of the address the parcel leaves from.
    const shipFrom = locationId || (await resolveOrderShipFromLocation(container, input.orderId)).locationId
    const { data: from } = shipFrom
      ? await query.graph({ entity: "stock_location", fields: ["id", "address.postal_code"], filters: { id: shipFrom } })
      : { data: [] }
    originPincode = String(from?.[0]?.address?.postal_code || "").trim()
    if (!originPincode) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Add the PIN code of the address you send from, under Settings → Locations, to see the courier's price."
      )
    }
  } else if (needsOrigin) {
    if (!provider.listPickupLocations) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${carrier} rates need an origin pincode but the provider cannot list pickup locations`
      )
    }
    const pickups = await provider.listPickupLocations()
    const pickup = pickRatesPickup(pickups, preferredNickname)
    originPincode = String(pickup?.pincode || "").trim()
    if (!originPincode) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `No ${carrier} pickup location with a pincode is configured. Register a pickup location before requesting courier rates.`
      )
    }
  }

  const cod = order.metadata?.payment_mode === "cod"
  const weightGrams = input.weightGrams || DEFAULT_WEIGHT_GRAMS

  // `destination_country` is what makes the adapter reach for its cross-border
  // product. Omitting it was why international orders came back with an empty
  // courier list: the quote went to the India-only pincode endpoint, which has
  // no couriers to offer for a foreign postcode and reports that as success.
  const rates = await provider.getRates({
    origin_pincode: originPincode,
    destination_pincode: destinationPincode,
    destination_country: destinationCountry || undefined,
    weight_grams: weightGrams,
    dimensions_cm: input.dimensionsCm,
    cod,
  })

  // #2949, opt-in. The B2B accounts are domestic, so an export gets no block.
  const laneBlock =
    // JYT's B2B lanes are not part of a partner's own account.
    input.includeLane && !international && !ownAccount && !link
      ? await buildShipmentLaneBlock(container, {
          origin_pincode: originPincode || undefined,
          destination_pincode: destinationPincode,
          weight_grams: weightGrams,
          dimensions_cm: input.dimensionsCm,
          cod,
        })
      : null

  return {
    ...(laneBlock ?? {}),
    origin_pincode: originPincode,
    destination_pincode: destinationPincode,
    destination_country: destinationCountry || undefined,
    international,
    weight_grams: weightGrams,
    dimensions_cm: input.dimensionsCm,
    cod,
    rates,
    ...(ownAccount ? { own_account: true } : {}),
  }
}

/**
 * Parse the shared `?weight_grams=&length_cm=&width_cm=&height_cm=` rate-quote
 * query into workflow input. Exported so all four rate routes (admin/partner ×
 * order/inventory-order) accept the SAME parameters — the previous per-route
 * hand-parsing is how dimensions ended up supported on the label call but not on
 * the quote, which then priced a different parcel than the one that shipped.
 *
 * Dimensions are all-or-nothing: a partial box (length but no height) can't be
 * turned into a volume, and guessing the missing side would silently change the
 * price. Pure — unit-tested.
 */
export function parseRateQuery(query: Record<string, any>): {
  carrier?: string
  weightGrams?: number
  dimensionsCm?: Dimensions
  includeLane?: boolean
} {
  const num = (v: any): number | undefined => {
    if (v == null || v === "") return undefined
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : undefined
  }

  const carrier =
    typeof query.carrier === "string" && query.carrier ? query.carrier : undefined

  const length = num(query.length_cm ?? query.length)
  const width = num(query.width_cm ?? query.width ?? query.breadth)
  const height = num(query.height_cm ?? query.height)

  return {
    carrier,
    weightGrams: num(query.weight_grams),
    dimensionsCm:
      length != null && width != null && height != null
        ? { length, width, height }
        : undefined,
    // Absent unless asked for, so existing callers get the same object back.
    ...(wantsLaneBlock(query.include_lane) ? { includeLane: true } : {}),
  }
}
