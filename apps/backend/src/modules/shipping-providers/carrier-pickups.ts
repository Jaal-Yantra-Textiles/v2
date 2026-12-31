/**
 * Carrier-agnostic "make sure this location is a usable pickup" helper.
 *
 * Every carrier refuses a shipment from an unregistered origin, but each has its
 * own registration call and its own metadata key, and callers kept hardcoding
 * Shiprocket's. `create-production-run-transfer.ts` did exactly that: it called
 * `registerShiprocketPickup` no matter which carrier the caller asked for, so a
 * transfer booked with `carrier: "delhivery"` handed Delhivery a SHIPROCKET
 * nickname it had never seen — the same failure as order #5003, on a second
 * surface.
 *
 * Dispatching on the carrier in use is the fix, and keeps the next carrier a
 * one-entry change rather than another hardcoded branch.
 */
import { MedusaContainer } from "@medusajs/framework/types"

import {
  SHIPROCKET_PICKUP_METADATA_KEY,
  registerShiprocketPickup,
} from "./pickup-locations"
import {
  DELHIVERY_WAREHOUSE_METADATA_KEY,
  registerDelhiveryWarehouse,
} from "./delhivery-warehouses"

/** The `stock_location.metadata` key holding a carrier's pickup name. */
export function carrierPickupMetadataKey(carrier: string): string | undefined {
  if (carrier === "shiprocket") return SHIPROCKET_PICKUP_METADATA_KEY
  /**
   * 🔴 `starfleet` shares Delhivery's warehouse registry, and therefore its
   * metadata key. Delhivery International has no warehouse-create endpoint of
   * its own: a StarFleet pickup is registered through the DOMESTIC
   * `clientwarehouse/create` and then referenced by that same name as
   * `pickup_warehouse_id`.
   *
   * Without this entry `starfleet` fell through to the Shiprocket branch below
   * and would have registered a SHIPROCKET nickname for a Delhivery warehouse —
   * the exact defect this file was written to stop, on a third surface.
   */
  if (carrier === "delhivery" || carrier === "starfleet") {
    return DELHIVERY_WAREHOUSE_METADATA_KEY
  }
  return undefined
}

/**
 * Carriers that take the ship-from address INLINE on every booking (`input.from`)
 * and keep no pickup registry. DTDC: the retail and B2B bookings both read the
 * origin from `from`. Blue Dart: same. Kept in step with
 * `INLINE_ORIGIN_CARRIERS` (workflows/inventory_orders/lib/manual-carriers).
 */
export const INLINE_ORIGIN_PICKUP_CARRIERS = ["dtdc", "bluedart"] as const

export const isInlineOriginPickupCarrier = (carrier?: string | null): boolean =>
  (INLINE_ORIGIN_PICKUP_CARRIERS as readonly string[]).includes(
    String(carrier || "").trim().toLowerCase()
  )

/**
 * The registered pickup name to ship this location's goods from, registering it
 * with the carrier on the fly when it has none. Idempotent.
 *
 * There is deliberately NO any-registered-pickup fallback: every party shares
 * one carrier account, so "first registered pickup" is someone else's warehouse.
 *
 * Two cases register nothing, and answer the location's own name (for the
 * record) instead:
 *  - DTDC / Blue Dart: the ship-from goes inline as `input.from`. They used to
 *    fall through to the Shiprocket branch below and register a SHIPROCKET
 *    nickname for a DTDC booking (#2949, a run's "Send onwards" on DTDC).
 *  - Delhivery on the B2B lane (`lane: "b2b"`): the B2B account keeps its OWN
 *    warehouse list, and the B2B adapter registers the ship-from there itself
 *    from `input.from` (country sent as "India", see `delhiveryB2bCountry`).
 *    The retail registry is not touched.
 * The caller MUST then put the ship-from address on the booking's `from`.
 */
export async function ensureCarrierPickup(
  container: MedusaContainer,
  carrier: string,
  locationId: string,
  opts?: {
    email?: string
    metadata?: Record<string, any> | null
    /** The location's name, returned as the pickup name when nothing is registered. */
    name?: string | null
    /** "b2b": the booking goes on the carrier's B2B account (Delhivery). */
    lane?: "b2b" | "b2c"
  }
): Promise<string> {
  const inlineName = () => String(opts?.name ?? "").trim() || locationId
  if (isInlineOriginPickupCarrier(carrier)) return inlineName()
  if (carrier === "delhivery" && opts?.lane === "b2b") return inlineName()

  const key = carrierPickupMetadataKey(carrier)
  const recorded = key
    ? ((opts?.metadata as any)?.[key] as string | undefined)
    : undefined
  if (recorded) return recorded

  if (carrier === "delhivery" || carrier === "starfleet") {
    /**
     * ⚠️ The registry is PER-ENVIRONMENT: a warehouse created against
     * Delhivery's staging host does not exist in prod, and vice versa. This
     * registers wherever the DOMESTIC Delhivery client points, so that must
     * agree with `STARFLEET_ENV` or the manifest fails on a warehouse the
     * carrier has never heard of — and it reads like bad shipment data.
     */
    const reg = await registerDelhiveryWarehouse(container, locationId, {
      email: opts?.email,
    })
    return reg.name
  }

  const reg = await registerShiprocketPickup(container, locationId, {
    email: opts?.email,
  })
  return reg.name
}
