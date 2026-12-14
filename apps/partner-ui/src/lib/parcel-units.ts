/**
 * The parcel box in the Create fulfillment form is in GRAMS and CENTIMETRES.
 * A value under 1 is almost always the wrong unit: a partner typed 0.035 for
 * a 35 g parcel (kilograms) and 0.5 for 50 cm sides (metres), 2026-12-15.
 * The courier would have been booked on nonsense, so the form says so in red
 * and offers the converted number. The backend refuses the same values
 * (`parcelProblems` in apps/backend/src/lib/shipment-preflight.ts).
 */
export type ParcelField = "weight_grams" | "length_cm" | "width_cm" | "height_cm"

export const PARCEL_FIELDS: ParcelField[] = ["weight_grams", "length_cm", "width_cm", "height_cm"]

export type ParcelUnitIssue = {
  message: string
  /** The value in the right unit, offered as a one-tap fix. */
  suggestion: number
  suggestionLabel: string
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** What is wrong with one parcel value, or null when it is fine or blank. */
export function parcelUnitIssue(field: ParcelField, value: unknown): ParcelUnitIssue | null {
  const n = typeof value === "number" ? value : Number(value)
  if (!Number.isFinite(n) || n <= 0 || n >= 1) return null
  if (field === "weight_grams") {
    const g = round1(n * 1000)
    return {
      message: `Weight is in grams. ${n} g is too light for a parcel: for ${n} kg enter ${g}.`,
      suggestion: g,
      suggestionLabel: `Use ${g} g`,
    }
  }
  const cm = round1(n * 100)
  return {
    message: `Sides are in centimetres. ${n} cm is too small: for ${n} m enter ${cm}.`,
    suggestion: cm,
    suggestionLabel: `Use ${cm} cm`,
  }
}
