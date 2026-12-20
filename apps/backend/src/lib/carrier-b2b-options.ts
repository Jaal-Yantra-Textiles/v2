/**
 * #2949 — the B2B courier options for one parcel, for the rate screens.
 *
 * Asked for with `?include_lane=1` on the shipping-rate routes. It never
 * changes the existing `rates` rows (shipped apps decode every one of them);
 * it adds one block beside them:
 *
 *   lane         which rails this parcel is on, and the weights behind it
 *   b2b_options  for a parcel above the threshold: each B2B account, whether
 *                it can be used, why not, its live quote where the carrier
 *                has one, and our own rate-card estimate where a card is loaded
 *
 * At or below the threshold `b2b_options` is empty: the parcel stays on
 * today's rails.
 */
import { MedusaContainer } from "@medusajs/framework/types"

import { resolveB2bProvider } from "../modules/shipping-providers/resolver"
import {
  B2B_LANE_CARRIERS,
  b2bRoutingEnabled,
  laneForShipment,
  ShipmentLaneInfo,
} from "../modules/shipping-providers/shipment-lane"
import type {
  Dimensions,
  RateOption,
  ShipmentKind,
} from "../modules/shipping-providers/provider-interface"
import { quoteFromActiveCards } from "./carrier-rate-card-store"
import type { CarrierQuote, ZoneAddress } from "./carrier-rates"

export type B2bCarrierOption = {
  carrier: string
  account: "b2b"
  label: string
  /** The account is set up and can take this parcel. */
  available: boolean
  /** Why it cannot be used, or why there is no live quote. */
  reason: string | null
  /** The service a booking would go on (DTDC). */
  service?: string
  /** The carrier's own quote. Empty when it has no rate API or the call failed. */
  rates: RateOption[]
  /** Our estimate from the loaded rate cards (before GST), cheapest first. */
  card_estimates: CarrierQuote[]
}

export type ShipmentLaneBlock = {
  lane: ShipmentLaneInfo & {
    /** False until CARRIER_B2B_ROUTING=1: bookings still go on the retail accounts. */
    routing_enabled: boolean
  }
  b2b_options: B2bCarrierOption[]
}

const LABELS: Record<string, string> = { dtdc: "DTDC B2B", delhivery: "Delhivery B2B" }

export type B2bOptionsInput = {
  origin_pincode?: string
  destination_pincode?: string
  weight_grams: number
  dimensions_cm?: Dimensions
  cod?: boolean
  /** `inventory_order` puts the parcel on the B2B lane whatever it weighs. */
  shipment_kind?: ShipmentKind
  /** City + state of both ends, for the rate-card zone. Optional. */
  from?: ZoneAddress
  to?: ZoneAddress
}

/** Card estimates for one carrier; [] when no card, no addresses or no module. */
async function cardEstimates(
  container: MedusaContainer,
  carrier: string,
  input: B2bOptionsInput
): Promise<CarrierQuote[]> {
  if (!input.from?.province || !input.to?.province) return []
  try {
    const d = input.dimensions_cm
    const { quotes } = await quoteFromActiveCards(container, {
      carrier,
      lane: "b2b",
      from: input.from,
      to: input.to,
      actual_kg: input.weight_grams / 1000,
      boxes: d ? [{ length_cm: d.length, width_cm: d.width, height_cm: d.height }] : [],
    })
    return quotes
  } catch {
    return []
  }
}

export async function buildShipmentLaneBlock(
  container: MedusaContainer,
  input: B2bOptionsInput,
  env: Record<string, string | undefined> = process.env
): Promise<ShipmentLaneBlock> {
  const info = laneForShipment(input, env)
  const block: ShipmentLaneBlock = {
    lane: { ...info, routing_enabled: b2bRoutingEnabled(env) },
    b2b_options: [],
  }
  if (info.lane !== "b2b") return block

  for (const carrier of B2B_LANE_CARRIERS) {
    const resolved = resolveB2bProvider(carrier, env)
    const option: B2bCarrierOption = {
      carrier,
      account: "b2b",
      label: LABELS[carrier] ?? carrier,
      available: !!resolved.provider,
      reason: resolved.provider ? null : resolved.reason ?? "Not set up.",
      ...(resolved.service ? { service: resolved.service } : {}),
      rates: [],
      card_estimates: await cardEstimates(container, carrier, input),
    }
    if (resolved.provider) {
      if (!resolved.provider.getRates) {
        option.reason = option.card_estimates.length
          ? "No live rate API; the estimate is from our rate card."
          : "No live rate API, and no B2B rate card is loaded for this carrier."
      } else if (!input.origin_pincode || !input.destination_pincode) {
        option.reason = "Both pincodes are needed for a quote."
      } else {
        try {
          option.rates = await resolved.provider.getRates({
            origin_pincode: input.origin_pincode,
            destination_pincode: input.destination_pincode,
            weight_grams: input.weight_grams,
            dimensions_cm: input.dimensions_cm,
            cod: input.cod,
            shipment_kind: input.shipment_kind,
          })
          if (!option.rates.length) option.reason = "The carrier returned no price for this lane."
        } catch (e: any) {
          option.reason = e?.message ? String(e.message) : "The carrier did not quote."
        }
      }
    }
    block.b2b_options.push(option)
  }
  return block
}

/**
 * PURE. The B2B options as ordinary rate rows (the shape every rate screen
 * already decodes), plus `carrier` and `account`. Cheapest first.
 *
 * - Delhivery B2B: its live freight estimate.
 * - DTDC B2B: DTDC has no rate API, so the row is our rate-card estimate
 *   (`is_estimate: true`), and there is no row when no card is loaded.
 * An account that is not set up gives no row; its reason is in `b2b_options`.
 */
export function b2bRateRows(
  block: ShipmentLaneBlock
): (RateOption & { carrier: string; account: "b2b"; is_estimate?: boolean })[] {
  const rows: (RateOption & { carrier: string; account: "b2b"; is_estimate?: boolean })[] = []
  for (const o of block.b2b_options) {
    if (!o.available) continue
    if (o.rates.length) {
      for (const r of o.rates) rows.push({ ...r, carrier: o.carrier, account: "b2b" })
    } else if (o.card_estimates.length) {
      const est = o.card_estimates[0]
      rows.push({
        courier_id: `${o.carrier}_b2b`,
        courier_name: o.label,
        amount: est.total,
        currency_code: String(est.currency || "inr").toLowerCase(),
        carrier: o.carrier,
        account: "b2b",
        is_estimate: true,
      })
    }
  }
  rows.sort((a, b) => a.amount - b.amount)
  return rows.map((r, i) => ({ ...r, is_recommended: i === 0 }))
}

/** `?include_lane=1` (or true). */
export const wantsLaneBlock = (v: unknown): boolean => {
  const s = String(Array.isArray(v) ? v[0] : v ?? "").trim().toLowerCase()
  return s === "1" || s === "true"
}
