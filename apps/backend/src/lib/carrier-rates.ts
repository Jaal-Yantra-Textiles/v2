/**
 * #2949 — price a shipment from a carrier's contracted rate card, and decide
 * whether it is a B2B shipment.
 *
 * Founder (2026-12-20): a shipment whose chargeable weight is ABOVE 10 kg is a
 * B2B shipment and B2B rates apply, whatever the order kind. Below that, the
 * retail (B2C) rails stay as they are.
 *
 * Everything here is pure: the rate card comes in as data (the
 * `carrier_rate_card` row), so the private numbers never live in code.
 */

export type CarrierZone =
  | "within_city"
  | "within_state"
  | "within_zone"
  | "metros"
  | "rest_of_india"
  | "special_destination"

export const CARRIER_ZONES: CarrierZone[] = [
  "within_city",
  "within_state",
  "within_zone",
  "metros",
  "rest_of_india",
  "special_destination",
]

/**
 * One zone's prices.
 * - `flat`: price for a parcel up to `upto_kg` (e.g. 0.25 kg, 0.5 kg).
 * - `step`: each further `kg` (e.g. 0.5) costs `amount`, until `per_kg` applies.
 * - `per_kg`: above `above_kg`, a price per kg (weight rounded UP to a whole
 *   kg). `whole` charges every kg at that rate (how DTDC's "per kg > 10 kg"
 *   reads); `excess` charges only the kgs above `above_kg` on top of the
 *   price at `above_kg`.
 */
export type CarrierZoneRate = {
  flat: { upto_kg: number; amount: number }[]
  step?: { kg: number; amount: number }
  per_kg?: { above_kg: number; amount: number; mode?: "whole" | "excess" }
}

export type CarrierRateCardData = {
  carrier: string
  service: string
  lane: "b2c" | "b2b"
  currency: string
  volumetric_divisor: number
  fuel_surcharge_percent: number
  zones: Partial<Record<CarrierZone, CarrierZoneRate>>
  risk_surcharge?: { percent: number; min_amount?: number } | null
}

export type ParcelBox = { length_cm: number; width_cm: number; height_cm: number }

const round2 = (n: number) => Math.round(n * 100) / 100

// ─── Weight and lane ──────────────────────────────────────────────────────────

export const DEFAULT_B2B_THRESHOLD_KG = 10

/** The B2B threshold, from CARRIER_B2B_THRESHOLD_KG or 10 kg. */
export const b2bThresholdKg = (env: Record<string, string | undefined> = process.env): number => {
  const n = Number(env.CARRIER_B2B_THRESHOLD_KG)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_B2B_THRESHOLD_KG
}

/** Volumetric weight of the boxes: Σ L×B×H / divisor (kg). */
export const volumetricKg = (boxes: ParcelBox[], divisor: number): number =>
  divisor > 0
    ? boxes.reduce((sum, b) => sum + (b.length_cm * b.width_cm * b.height_cm) / divisor, 0)
    : 0

/** What the carrier charges on: the higher of actual and volumetric weight. */
export const chargeableKg = (actualKg: number, boxes: ParcelBox[] = [], divisor = 0): number =>
  round2(Math.max(actualKg || 0, volumetricKg(boxes, divisor)))

/** Above the threshold (10 kg) is B2B; at or below is retail (B2C). */
export const shipmentLane = (
  chargeableWeightKg: number,
  thresholdKg: number = b2bThresholdKg()
): "b2c" | "b2b" => (chargeableWeightKg > thresholdKg ? "b2b" : "b2c")

// ─── Zone ─────────────────────────────────────────────────────────────────────

/**
 * Regions used for "within zone". DTDC's contract does not list them; this is
 * the usual courier split. Confirm with DTDC before relying on a quote that
 * lands on `within_zone`.
 */
const REGION_OF_STATE: Record<string, "north" | "west" | "south" | "east" | "north_east"> = {
  delhi: "north",
  haryana: "north",
  punjab: "north",
  chandigarh: "north",
  "himachal pradesh": "north",
  uttarakhand: "north",
  "uttar pradesh": "north",
  rajasthan: "north",
  "jammu and kashmir": "north",
  ladakh: "north",
  maharashtra: "west",
  gujarat: "west",
  goa: "west",
  "dadra and nagar haveli and daman and diu": "west",
  "madhya pradesh": "west",
  chhattisgarh: "west",
  karnataka: "south",
  kerala: "south",
  "tamil nadu": "south",
  "andhra pradesh": "south",
  telangana: "south",
  puducherry: "south",
  lakshadweep: "south",
  "west bengal": "east",
  odisha: "east",
  bihar: "east",
  jharkhand: "east",
  sikkim: "east",
  "andaman and nicobar islands": "east",
  assam: "north_east",
  "arunachal pradesh": "north_east",
  nagaland: "north_east",
  meghalaya: "north_east",
  manipur: "north_east",
  tripura: "north_east",
  mizoram: "north_east",
}

/** From the contract: these destinations are always "special". */
const SPECIAL_STATES = new Set([
  "jammu and kashmir",
  "ladakh",
  "arunachal pradesh",
  "assam",
  "nagaland",
  "meghalaya",
  "manipur",
  "tripura",
  "mizoram",
  "andaman and nicobar islands",
])

/** From the contract: Delhi, Mumbai, Kolkata, Chennai, Bengaluru, Hyderabad, Ahmedabad, Pune. */
const METRO_ALIASES: Record<string, string> = {
  delhi: "delhi",
  "new delhi": "delhi",
  mumbai: "mumbai",
  bombay: "mumbai",
  kolkata: "kolkata",
  calcutta: "kolkata",
  chennai: "chennai",
  madras: "chennai",
  bengaluru: "bengaluru",
  bangalore: "bengaluru",
  hyderabad: "hyderabad",
  ahmedabad: "ahmedabad",
  pune: "pune",
}

const STATE_CODES: Record<string, string> = {
  dl: "delhi", hr: "haryana", pb: "punjab", ch: "chandigarh", hp: "himachal pradesh",
  uk: "uttarakhand", ut: "uttarakhand", up: "uttar pradesh", rj: "rajasthan",
  jk: "jammu and kashmir", la: "ladakh", mh: "maharashtra", gj: "gujarat", ga: "goa",
  dn: "dadra and nagar haveli and daman and diu", dd: "dadra and nagar haveli and daman and diu",
  mp: "madhya pradesh", cg: "chhattisgarh", ct: "chhattisgarh", ka: "karnataka", kl: "kerala",
  tn: "tamil nadu", ap: "andhra pradesh", tg: "telangana", ts: "telangana", py: "puducherry",
  ld: "lakshadweep", wb: "west bengal", or: "odisha", od: "odisha", br: "bihar", jh: "jharkhand",
  sk: "sikkim", an: "andaman and nicobar islands", as: "assam", ar: "arunachal pradesh",
  nl: "nagaland", ml: "meghalaya", mn: "manipur", tr: "tripura", mz: "mizoram",
}

/** "IN-DL", "DL", "Delhi", "Jammu & Kashmir", "Orissa" → canonical lower-case name. */
export const normaliseIndianState = (raw?: string | null): string | null => {
  if (!raw) return null
  let s = raw.trim().toLowerCase().replace(/^in-/, "").replace(/&/g, "and").replace(/\s+/g, " ")
  if (STATE_CODES[s]) return STATE_CODES[s]
  if (s === "orissa") s = "odisha"
  if (s === "pondicherry") s = "puducherry"
  if (s === "nct of delhi" || s === "new delhi") s = "delhi"
  return REGION_OF_STATE[s] ? s : null
}

const normaliseCity = (raw?: string | null): string =>
  (raw ?? "").trim().toLowerCase().replace(/\s+/g, " ")

export type ZoneAddress = { city?: string | null; province?: string | null }

/**
 * Which column of the rate card a lane falls in. Most specific wins: same
 * city, same state, a special destination, same region, a metro, else rest
 * of India. `assumed` is true when a state could not be read (the quote is
 * then on rest_of_india and should be treated as an estimate).
 */
export const resolveCarrierZone = (
  from: ZoneAddress,
  to: ZoneAddress
): { zone: CarrierZone; assumed: boolean } => {
  const fromState = normaliseIndianState(from.province)
  const toState = normaliseIndianState(to.province)
  const fromCity = normaliseCity(from.city)
  const toCity = normaliseCity(to.city)
  const metro = (c: string) => METRO_ALIASES[c]

  if (fromCity && toCity && (fromCity === toCity || (metro(fromCity) && metro(fromCity) === metro(toCity)))) {
    return { zone: "within_city", assumed: false }
  }
  if (!toState) {
    return { zone: metro(toCity) ? "metros" : "rest_of_india", assumed: true }
  }
  if (fromState && fromState === toState) return { zone: "within_state", assumed: false }
  if (SPECIAL_STATES.has(toState)) return { zone: "special_destination", assumed: false }
  if (fromState && REGION_OF_STATE[fromState] === REGION_OF_STATE[toState]) {
    return { zone: "within_zone", assumed: false }
  }
  if (metro(toCity)) return { zone: "metros", assumed: false }
  return { zone: "rest_of_india", assumed: !fromState }
}

// ─── Price ────────────────────────────────────────────────────────────────────

/** Freight for one zone at a chargeable weight, before fuel and risk. */
export const freightFor = (rate: CarrierZoneRate, weightKg: number): number => {
  const w = Math.max(weightKg, 0.001)
  const flat = [...(rate.flat ?? [])].sort((a, b) => a.upto_kg - b.upto_kg)
  if (!flat.length) throw new Error("Rate card zone has no base price")

  const fits = flat.find((f) => w <= f.upto_kg + 1e-9)
  if (fits) return fits.amount

  const last = flat[flat.length - 1]
  const stepped = (kg: number) => {
    if (!rate.step) return null
    const steps = Math.ceil((kg - last.upto_kg) / rate.step.kg - 1e-9)
    return last.amount + steps * rate.step.amount
  }

  if (rate.per_kg && w > rate.per_kg.above_kg) {
    const kg = Math.ceil(w - 1e-9)
    if ((rate.per_kg.mode ?? "whole") === "whole") return kg * rate.per_kg.amount
    const atThreshold = stepped(rate.per_kg.above_kg) ?? last.amount
    return atThreshold + (kg - rate.per_kg.above_kg) * rate.per_kg.amount
  }
  const s = stepped(w)
  if (s != null) return s
  throw new Error(`No price above ${last.upto_kg} kg on this rate card`)
}

export type CarrierQuote = {
  carrier: string
  service: string
  lane: "b2c" | "b2b"
  zone: CarrierZone
  zone_assumed: boolean
  chargeable_kg: number
  currency: string
  freight: number
  fuel_surcharge: number
  risk_surcharge: number
  /** Before GST (GST is extra on courier services). */
  total: number
}

/**
 * Price a shipment on a rate card. `declared_value` adds the risk surcharge
 * (owner's risk) when the card has one.
 */
export const quoteFromRateCard = (
  card: CarrierRateCardData,
  input: {
    from: ZoneAddress
    to: ZoneAddress
    actual_kg: number
    boxes?: ParcelBox[]
    declared_value?: number
  }
): CarrierQuote => {
  const { zone, assumed } = resolveCarrierZone(input.from, input.to)
  const rate = card.zones[zone]
  if (!rate) throw new Error(`${card.carrier} ${card.service} has no price for ${zone}`)
  const kg = chargeableKg(input.actual_kg, input.boxes ?? [], card.volumetric_divisor)
  const freight = round2(freightFor(rate, kg))
  const fuel = round2((freight * (card.fuel_surcharge_percent || 0)) / 100)
  const risk =
    card.risk_surcharge && input.declared_value
      ? round2(
          Math.max(
            (input.declared_value * card.risk_surcharge.percent) / 100,
            card.risk_surcharge.min_amount ?? 0
          )
        )
      : 0
  return {
    carrier: card.carrier,
    service: card.service,
    lane: card.lane,
    zone,
    zone_assumed: assumed,
    chargeable_kg: kg,
    currency: card.currency,
    freight,
    fuel_surcharge: fuel,
    risk_surcharge: risk,
    total: round2(freight + fuel + risk),
  }
}
