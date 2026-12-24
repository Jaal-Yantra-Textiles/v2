/**
 * #2949 — send each call on a carrier to the right ACCOUNT: retail (B2C) or B2B.
 *
 * `resolveShippingProvider(container, "dtdc" | "delhivery")` returns this
 * wrapper around the B2C adapter. Callers keep calling one provider; the
 * wrapper decides per call:
 *
 *  - `getRates` / `createShipment`: by the parcel itself, through
 *    `laneForShipment` (the same helper for both, so quote and booking agree):
 *    an inventory-order or production-run transfer parcel is B2B, anything
 *    else is B2B above 10 kg.
 *    Only when routing is switched on (CARRIER_B2B_ROUTING=1).
 *  - `getLabel` / `track` / `cancelShipment` / `schedulePickup`: by the
 *    booking's own record. A B2B booking is stamped
 *    `provider_refs.carrier_lane = "b2b"`, and that stamp is followed whether
 *    or not routing is still on.
 *
 * 🔴 There is no fallback to the B2C account. A parcel on the B2B lane with no
 * B2B account is refused, with the reason. Booking 30 kg on the retail
 * contract because a key was missing is exactly what this must not do.
 *
 * The carrier id does not change: rows keep `carrier: "dtdc"` / `"delhivery"`,
 * so every existing screen, job and app reads them as before.
 */
import { MedusaError } from "@medusajs/framework/utils"

import {
  CreateShipmentInput,
  LabelResult,
  RateOption,
  RateQuery,
  SchedulePickupInput,
  SchedulePickupResult,
  ShipmentKind,
  ShipmentRef,
  ShipmentResult,
  ShippingProviderClient,
  TrackingResult,
} from "./provider-interface"
import { CARRIER_LANE_REF, laneForShipment, ShipmentLaneInfo } from "./shipment-lane"

/**
 * PURE. The B2B-only choices a booking asked for. On the retail account they
 * would be dropped without a word (a parcel "insured" that is not), so the
 * router refuses instead.
 */
export function b2bOnlyChoices(input: CreateShipmentInput): string[] {
  return [
    input.freight_mode ? "freight paid by the consignee or at pickup" : "",
    input.insurance === true ? "insurance" : "",
    input.pending_booking_ref ? "picking up an earlier B2B booking" : "",
  ].filter(Boolean)
}

export type LaneRoutingOptions = {
  /** Display name for messages: "DTDC", "Delhivery". */
  label: string
  /** The B2B account's client, or null when it is not set up. */
  b2b: ShippingProviderClient | null
  /** Why `b2b` is null. Shown to the operator. */
  b2bUnavailableReason?: string
  /** Decide new quotes and bookings by weight. Off = everything new stays B2C. */
  routingEnabled: boolean
  env?: Record<string, string | undefined>
}

const refLane = (ref?: ShipmentRef | null): "b2b" | "b2c" | null => {
  const v = String(ref?.provider_refs?.[CARRIER_LANE_REF] ?? "").toLowerCase()
  return v === "b2b" ? "b2b" : v === "b2c" ? "b2c" : null
}

/** A tracking answer that actually found the parcel. */
const tracked = (t?: TrackingResult | null): boolean =>
  !!t && (t.events?.length > 0 || !/^(unknown|not found)?$/i.test(String(t.current_status || "").trim()))

export function withLaneRouting(
  b2c: ShippingProviderClient,
  opts: LaneRoutingOptions
): ShippingProviderClient {
  const { label, b2b } = opts

  const requireB2b = (info: ShipmentLaneInfo | null, action: string): ShippingProviderClient => {
    if (b2b) return b2b
    const why = opts.b2bUnavailableReason || `The ${label} B2B account is not set up.`
    const weight = !info
      ? "This booking was made on the B2B account. "
      : info.decided_by === "inventory_order"
        ? "Inventory orders go B2B, whatever the weight. "
        : info.decided_by === "production_run_transfer"
          ? "Production-run goods go B2B, whatever the weight. "
          : `This parcel is ${info.chargeable_kg} kg chargeable (above ${info.threshold_kg} kg), so it goes B2B. `
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${label} cannot ${action}. ${weight}${why} It is not sent on the retail account instead.`
    )
  }

  const laneFor = (input: {
    weight_grams?: number
    dimensions_cm?: any
    shipment_kind?: ShipmentKind
  }): ShipmentLaneInfo | null => {
    if (!opts.routingEnabled) return null
    const info = laneForShipment(input, opts.env)
    return info.lane === "b2b" ? info : null
  }

  const getRates = async (query: RateQuery): Promise<RateOption[]> => {
    const info = laneFor(query)
    if (!info) {
      if (!b2c.getRates) {
        throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${label} does not quote rates.`)
      }
      return b2c.getRates(query)
    }
    const provider = requireB2b(info, "quote this parcel")
    if (!provider.getRates) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${label} B2B has no rate API. Use the rate card estimate instead.`
      )
    }
    return provider.getRates(query)
  }

  const createShipment = async (input: CreateShipmentInput): Promise<ShipmentResult> => {
    const info = laneFor(input)
    if (!info) {
      const asked = b2bOnlyChoices(input)
      if (asked.length) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `${opts.label}: ${asked.join(", ")} can only be booked on the B2B account, and this parcel is going on the retail account. Nothing was booked.`
        )
      }
      return b2c.createShipment(input)
    }
    const result = await requireB2b(info, "book this parcel").createShipment(input)
    return {
      ...result,
      provider_refs: {
        ...(result.provider_refs || {}),
        [CARRIER_LANE_REF]: "b2b",
        chargeable_kg: info.chargeable_kg,
      },
    }
  }

  const byRef =
    <T>(method: "getLabel" | "cancelShipment", action: string) =>
    async (ref: ShipmentRef): Promise<T> => {
      const target = refLane(ref) === "b2b" ? requireB2b(null, action) : b2c
      return (target as any)[method](ref)
    }

  const track = async (ref: ShipmentRef): Promise<TrackingResult> => {
    const lane = refLane(ref)
    if (lane === "b2b") return requireB2b(null, "track this parcel").track(ref)
    if (lane === "b2c" || !b2b) return b2c.track(ref)
    // Only an AWB, no record of the account (the public tracking page, an
    // old row). Reading is safe on both: ask retail first, then B2B.
    let first: TrackingResult | undefined
    let firstError: unknown
    try {
      first = await b2c.track(ref)
    } catch (e) {
      firstError = e
    }
    if (tracked(first)) return first!
    try {
      const second = await b2b.track(ref)
      if (tracked(second)) return second
    } catch {
      // fall through to what retail said
    }
    if (first) return first
    throw firstError
  }

  const schedulePickup = async (input: SchedulePickupInput): Promise<SchedulePickupResult> => {
    const target = refLane(input.ref) === "b2b" ? requireB2b(null, "book this pickup") : b2c
    if (!target.schedulePickup) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${label} pickups are booked on the carrier's side.`
      )
    }
    return target.schedulePickup(input)
  }

  const overrides: Record<string, unknown> = {
    createShipment,
    getLabel: byRef<LabelResult>("getLabel", "fetch this label"),
    cancelShipment: byRef<{ success: boolean; raw?: any }>("cancelShipment", "cancel this booking"),
    track,
    // Offered only where an account has it, so `if (provider.getRates)` checks
    // read the same as before for a carrier that never quoted.
    ...(b2c.getRates || (opts.routingEnabled && b2b?.getRates) ? { getRates } : {}),
    ...(b2c.schedulePickup || b2b?.schedulePickup ? { schedulePickup } : {}),
  }

  // Everything else (serviceability, pickup registry, carrier-specific extras)
  // is the B2C adapter's own, untouched.
  return new Proxy(b2c, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && prop in overrides) return overrides[prop]
      const value = Reflect.get(target, prop, receiver)
      return typeof value === "function" ? value.bind(target) : value
    },
  }) as ShippingProviderClient
}
