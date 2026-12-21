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
import {
  DTDC_B2B_SERVICES,
  dtdcB2bServiceByName,
} from "../modules/shipping-providers/dtdc-b2b-services"

/**
 * One bookable service of a B2B account (DTDC B2B has three). Booking its
 * `courier_id` books that service.
 */
export type B2bServiceOption = {
  courier_id: string
  /** Stable service name: GROUND_EXPRESS, PRIORITY, PREMIUM. */
  service_type: string
  label: string
  /** The service a booking goes on when none is chosen. */
  is_default: boolean
  /** Our rate-card estimate before GST, or null: no price is ever made up. */
  amount: number | null
  currency_code: string
  is_estimate: boolean
  /** Why there is no amount, when there is none. */
  note: string | null
}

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
  /**
   * The services this account can book, default first (DTDC B2B only). Each
   * is priced from its own rate card when one is loaded; otherwise it is
   * listed with `amount: null`.
   */
  services?: B2bServiceOption[]
}

/**
 * PURE. DTDC B2B's three services for one parcel. A service is priced only
 * from a rate card that names THAT service; a card for another service, or
 * for none, prices nothing here.
 */
export function dtdcB2bServiceOptions(
  cardEstimates: CarrierQuote[],
  defaultService?: string
): B2bServiceOption[] {
  const fallback = dtdcB2bServiceByName(defaultService) ?? DTDC_B2B_SERVICES[0]
  return DTDC_B2B_SERVICES.map((def) => {
    const est = cardEstimates.find((q) => dtdcB2bServiceByName(q.service)?.key === def.key)
    return {
      courier_id: def.courier_id,
      service_type: def.service,
      label: def.label,
      is_default: def.key === fallback.key,
      amount: est ? est.total : null,
      currency_code: String(est?.currency || "inr").toLowerCase(),
      is_estimate: !!est,
      note: est
        ? "Estimate from our rate card, before GST. DTDC has no rate API."
        : "No price: DTDC has no rate API and no B2B rate card is loaded for this service. It can still be booked.",
    }
  }).sort((a, b) => Number(b.is_default) - Number(a.is_default))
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
  /** Price the quote with the same choices as the booking (Delhivery B2B). */
  cod_amount?: number
  insurance?: boolean
  declared_value?: number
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
    if (carrier === "dtdc") {
      option.services = dtdcB2bServiceOptions(option.card_estimates, resolved.service)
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
            cod_amount: input.cod_amount,
            insurance: input.insurance,
            declared_value: input.declared_value,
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
 * - DTDC B2B: DTDC has no rate API, so there is one row per SERVICE that a
 *   loaded rate card prices (`is_estimate: true`, `service_type`). A service
 *   with no card has no row here, because a row needs an amount and none is
 *   made up; it is still listed in `b2b_options[].services` with
 *   `amount: null`, and can be booked by its `courier_id`.
 * An account that is not set up gives no row; its reason is in `b2b_options`.
 */
export type B2bRateRow = RateOption & {
  carrier: string
  account: "b2b"
  is_estimate?: boolean
  service_type?: string
}

export function b2bRateRows(block: ShipmentLaneBlock): B2bRateRow[] {
  const rows: B2bRateRow[] = []
  for (const o of block.b2b_options) {
    if (!o.available) continue
    if (o.rates.length) {
      for (const r of o.rates) rows.push({ ...r, carrier: o.carrier, account: "b2b" })
    } else if (o.services) {
      for (const sv of o.services) {
        if (sv.amount == null) continue
        rows.push({
          courier_id: sv.courier_id,
          courier_name: sv.label,
          amount: sv.amount,
          currency_code: sv.currency_code,
          carrier: o.carrier,
          account: "b2b",
          is_estimate: true,
          service_type: sv.service_type,
        })
      }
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

/** `?insurance=1` and friends. */
export const queryFlag = (v: unknown): boolean => {
  const s = String(Array.isArray(v) ? v[0] : v ?? "").trim().toLowerCase()
  return s === "1" || s === "true"
}

/** `?include_lane=1` (or true). */
export const wantsLaneBlock = (v: unknown): boolean => {
  const s = String(Array.isArray(v) ? v[0] : v ?? "").trim().toLowerCase()
  return s === "1" || s === "true"
}
