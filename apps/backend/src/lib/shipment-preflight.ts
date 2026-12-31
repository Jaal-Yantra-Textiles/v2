import { MedusaError } from "@medusajs/framework/utils"

/**
 * Check a parcel before we ask a courier to book it.
 *
 * A courier refuses a booking with a missing phone or a malformed pincode, but
 * it says so badly: Delhivery answered order #5026 (2026-12-13, no buyer phone)
 * with "An internal Error has occurred", twice. Checking here first turns that
 * into a sentence the partner can act on, and costs no courier call.
 *
 * Pure: no container, no I/O, so every rule is unit-tested.
 */

export type PreflightAddress = {
  name?: string | null
  phone?: string | null
  address_1?: string | null
  city?: string | null
  postal_code?: string | null
  country_code?: string | null
}

export type PreflightInput = {
  /** Carrier being booked, for the message ("Delhivery", "shiprocket"). */
  carrier: string
  to: PreflightAddress
  weight_grams?: number | null
  /**
   * The packed box as the partner typed it (`fulfillment.metadata.parcel`),
   * unparsed, so an impossible value is refused in words instead of quietly
   * rounded away (a partner entered 0.035 g and 0.5 cm sides, 2026-12-15).
   */
  parcel?: unknown
}

const CARRIER_LABEL: Record<string, string> = {
  delhivery: "Delhivery",
  shiprocket: "Shiprocket",
  bluedart: "Blue Dart",
  dtdc: "DTDC",
  dhl: "DHL",
  "dhl-express": "DHL",
  ups: "UPS",
  fedex: "FedEx",
  auspost: "Australia Post",
  shipglobal: "ShipGlobal",
}

export const carrierLabel = (carrier: string): string => {
  const id = String(carrier || "").toLowerCase().replace(/_.*$/, "")
  return CARRIER_LABEL[id] ?? (id ? id.charAt(0).toUpperCase() + id.slice(1) : "The courier")
}

const isIndia = (cc: string | null | undefined) => !cc || ["in", "ind", "india"].includes(String(cc).trim().toLowerCase())

/**
 * An Indian mobile as the 10 digits couriers want, or null. Accepts the
 * prefixes Delhivery documents (91, +91, +91-, 91-, 0) and spaces/dashes.
 */
export function indianMobile(raw: string | null | undefined): string | null {
  let d = String(raw ?? "").replace(/[\s\-().]/g, "")
  if (d.startsWith("+")) d = d.slice(1)
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2)
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1)
  return /^[6-9]\d{9}$/.test(d) ? d : null
}

/** What is wrong with this parcel, in words a partner can fix. Empty = bookable. */
export function shipmentPreflightProblems(input: PreflightInput): string[] {
  const to = input.to || {}
  const problems: string[] = []
  const domestic = isIndia(to.country_code)
  const phone = String(to.phone ?? "").trim()

  if (!phone) problems.push("the buyer's phone number is missing")
  else if (domestic && !indianMobile(phone)) problems.push(`the buyer's phone number "${phone}" is not a valid Indian mobile number`)

  if (!String(to.address_1 ?? "").trim()) problems.push("the street address is missing")
  if (!String(to.city ?? "").trim()) problems.push("the city is missing")

  const pin = String(to.postal_code ?? "").replace(/\s/g, "")
  if (!pin) problems.push(domestic ? "the PIN code is missing" : "the postal code is missing")
  else if (domestic && !/^[1-9]\d{5}$/.test(pin)) problems.push(`the PIN code "${pin}" is not 6 digits`)

  if (input.weight_grams != null && !(Number(input.weight_grams) > 0)) problems.push("the parcel weight is missing")
  problems.push(...parcelProblems(input.parcel))
  return problems
}

/** Lightest a real parcel can be. */
export const MIN_PARCEL_WEIGHT_GRAMS = 1

const SIDE_LABEL = { length_cm: "length", width_cm: "width", height_cm: "height" } as const

/**
 * What is impossible about the box the partner entered. Weight is in GRAMS
 * and sides in CENTIMETRES.
 *   - A weight under 1 g is the wrong unit: 0.035 meant 0.035 kg = 35 g.
 *   - ONE thin side is real: a swatch envelope is 31 x 15 x 0.5 cm
 *     (2026-12-15). Sides are the wrong unit only when EVERY side given is
 *     under 1 cm: that is metres (0.31 x 0.15 x 0.005).
 * Blank/0/non-numbers are "not given" and pass: the products' own weight is
 * used then. Mirrors apps/partner-ui/src/lib/parcel-units.ts.
 */
export function parcelProblems(parcel: unknown): string[] {
  if (!parcel || typeof parcel !== "object") return []
  const raw = parcel as Record<string, unknown>
  const out: string[] = []
  const w = Number(raw.weight_grams)
  if (Number.isFinite(w) && w > 0 && w < MIN_PARCEL_WEIGHT_GRAMS) {
    out.push(`the parcel weight "${w} g" is too small: weight is in grams (for ${w} kg enter ${trimNumber(w * 1000)})`)
  }
  const sides = (["length_cm", "width_cm", "height_cm"] as const)
    .map((k) => [k, Number(raw[k])] as const)
    .filter(([, n]) => Number.isFinite(n) && n > 0)
  if (sides.length && sides.every(([, n]) => n < 1)) {
    for (const [k, n] of sides) {
      out.push(`the box ${SIDE_LABEL[k]} "${n} cm" is too small: sides are in centimetres (for ${n} m enter ${trimNumber(n * 100)})`)
    }
  }
  return out
}

function trimNumber(n: number): string {
  return String(Math.round(n * 10) / 10)
}

/** Throw a plain-language error when the parcel can't be booked yet. */
export function assertShipmentBookable(input: PreflightInput): void {
  const problems = shipmentPreflightProblems(input)
  if (!problems.length) return
  const list = problems.length === 1 ? problems[0] : `${problems.slice(0, -1).join(", ")} and ${problems[problems.length - 1]}`
  const parcelOnly = problems.every((p) => p.startsWith("the parcel") || p.startsWith("the box"))
  const where = parcelOnly ? "in the Parcel section" : "on the order's shipping address"
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `Can't book ${carrierLabel(input.carrier)} yet: ${list}. Fix it ${where}, then try again.`
  )
}

export type ParcelDetails = {
  weight_grams?: number
  length_cm?: number
  width_cm?: number
  height_cm?: number
}

/**
 * The packed box as the partner entered it in the fulfilment form
 * (`fulfillment.metadata.parcel`). Only positive, finite numbers survive, so a
 * stray "" or 0 never overrides the products' own weight.
 */
export function parcelFromMetadata(metadata: Record<string, any> | null | undefined): ParcelDetails {
  const raw = metadata?.parcel
  const out: ParcelDetails = {}
  if (!raw || typeof raw !== "object") return out
  for (const k of ["weight_grams", "length_cm", "width_cm", "height_cm"] as const) {
    const n = Number(raw[k])
    if (Number.isFinite(n) && n > 0) out[k] = Math.round(n * 10) / 10
  }
  return out
}
