import { CARRIER_ZONES, CarrierRateCardData, CarrierZone, CarrierZoneRate } from "./carrier-rates"

/**
 * #2949 — turn the DTDC contract (as extracted from the signed PDF into the
 * founder's private JSON) into rate cards. Only the SHAPE lives here: the
 * numbers come from the file, which is never committed (the repo is public).
 *
 * Services on the 28 Nov 2026 contract:
 * - Priority: ≤250 g, ≤500 g, +500 g steps, per kg above 10 kg (parcels, B2C)
 * - Premium: ≤500 g, +500 g steps, per kg above 5 kg (B2C)
 * - Ground Express: first 3 kg, then per kg (surface, B2B for heavy shipments)
 */

export type DtdcContractFile = {
  carrier: "dtdc"
  contract_date: string
  currency?: string
  source?: string
  services: {
    priority?: { volumetric_divisor_cm: number; rates: Record<string, any> }
    premium?: { volumetric_divisor_cm: number; rates: Record<string, any> }
    ground_express?: { volumetric_divisor_cm: number; rates: Record<string, any> }
  }
  surcharges: {
    fuel: { percent?: number }
    owner_risk?: unknown
  }
}

export type RateCardInput = CarrierRateCardData & {
  name: string
  valid_from: string
  source?: string
  notes?: string
}

const num = (v: unknown, what: string): number => {
  const n = Number(v)
  if (v === null || v === undefined || v === "" || !Number.isFinite(n)) {
    throw new Error(`DTDC contract: missing or unreadable ${what}`)
  }
  return n
}

const zonesFrom = (
  rates: Record<string, any>,
  service: string,
  toRate: (r: any, where: string) => CarrierZoneRate
): Partial<Record<CarrierZone, CarrierZoneRate>> => {
  const out: Partial<Record<CarrierZone, CarrierZoneRate>> = {}
  for (const z of CARRIER_ZONES) {
    if (!rates[z]) throw new Error(`DTDC contract: ${service} has no ${z} row`)
    out[z] = toRate(rates[z], `${service} ${z}`)
  }
  return out
}

/** The three rate cards from the contract file. Throws on any missing number. */
export const cardsFromDtdcContract = (file: DtdcContractFile): RateCardInput[] => {
  const fuel = num(file.surcharges?.fuel?.percent, "fuel surcharge percent")
  const base = {
    carrier: "dtdc",
    currency: file.currency ?? "inr",
    fuel_surcharge_percent: fuel,
    valid_from: file.contract_date,
    source: file.source,
  }
  const cards: RateCardInput[] = []
  const s = file.services

  if (s.priority) {
    cards.push({
      ...base,
      service: "priority",
      name: "DTDC Priority",
      lane: "b2c",
      volumetric_divisor: num(s.priority.volumetric_divisor_cm, "priority volumetric divisor"),
      risk_surcharge: { percent: 0.2 },
      zones: zonesFrom(s.priority.rates, "priority", (r, w) => ({
        flat: [
          { upto_kg: 0.25, amount: num(r.upto_250g, `${w} up to 250 g`) },
          { upto_kg: 0.5, amount: num(r.upto_500g, `${w} up to 500 g`) },
        ],
        step: { kg: 0.5, amount: num(r.addl_500g, `${w} additional 500 g`) },
        per_kg: { above_kg: 10, amount: num(r.per_kg_above_10kg, `${w} per kg above 10 kg`), mode: "whole" },
      })),
    })
  }

  if (s.premium) {
    cards.push({
      ...base,
      service: "premium",
      name: "DTDC Premium",
      lane: "b2c",
      volumetric_divisor: num(s.premium.volumetric_divisor_cm, "premium volumetric divisor"),
      risk_surcharge: { percent: 0.2 },
      zones: zonesFrom(s.premium.rates, "premium", (r, w) => ({
        flat: [{ upto_kg: 0.5, amount: num(r.upto_500g, `${w} up to 500 g`) }],
        step: { kg: 0.5, amount: num(r.addl_500g, `${w} additional 500 g`) },
        per_kg: { above_kg: 5, amount: num(r.per_kg_above_5kg, `${w} per kg above 5 kg`), mode: "whole" },
      })),
    })
  }

  if (s.ground_express) {
    cards.push({
      ...base,
      service: "ground_express",
      name: "DTDC Ground Express",
      lane: "b2b",
      volumetric_divisor: num(s.ground_express.volumetric_divisor_cm, "ground express volumetric divisor"),
      risk_surcharge: { percent: 0.2, min_amount: 50 },
      notes:
        "Read as: first 3 kg flat, then every kg at the per-kg rate. Confirm with DTDC.",
      zones: zonesFrom(s.ground_express.rates, "ground_express", (r, w) => ({
        flat: [{ upto_kg: 3, amount: num(r.upto_3kg, `${w} up to 3 kg`) }],
        per_kg: { above_kg: 3, amount: num(r.per_kg_above_3kg, `${w} per kg above 3 kg`), mode: "whole" },
      })),
    })
  }

  if (!cards.length) throw new Error("DTDC contract: no services found")
  return cards
}
