/**
 * The parcel box in the Create fulfillment form is in GRAMS and CENTIMETRES.
 *
 * A partner typed weight 0.035 (meant 35 g, typed in kg) on a swatch envelope
 * of 31 x 15 x 0.5 cm (2026-12-15). So:
 *   - a weight under 1 g is always the wrong unit: no parcel weighs that;
 *   - ONE thin side is real (an envelope is 0.5 cm deep). Sides are the wrong
 *     unit only when EVERY side given is under 1 cm: that is metres
 *     (0.31 x 0.15 x 0.005), not a box.
 * The form shows the problem in red with the converted number as a one-tap
 * fix. The backend refuses the same values (`parcelProblems` in
 * apps/backend/src/lib/shipment-preflight.ts).
 */
export type ParcelField = "weight_grams" | "length_cm" | "width_cm" | "height_cm"

const SIDES: ParcelField[] = ["length_cm", "width_cm", "height_cm"]

export type ParcelUnitIssue = {
  message: string
  /** The value in the right unit, offered as a one-tap fix. */
  suggestion: number
  suggestionLabel: string
}

const round1 = (n: number) => Math.round(n * 10) / 10
const given = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

const SIDE_NAME: Record<string, string> = { length_cm: "Length", width_cm: "Width", height_cm: "Height" }

/** Every value in the parcel that is in the wrong unit, keyed by field. */
export function parcelUnitIssues(
  parcel: Partial<Record<ParcelField, unknown>> | null | undefined
): Partial<Record<ParcelField, ParcelUnitIssue>> {
  const out: Partial<Record<ParcelField, ParcelUnitIssue>> = {}
  const p = parcel ?? {}

  const w = given(p.weight_grams)
  if (w !== null && w < 1) {
    const g = round1(w * 1000)
    out.weight_grams = {
      message: `Weight is in grams. ${w} g is too light for a parcel: for ${w} kg enter ${g}.`,
      suggestion: g,
      suggestionLabel: `Use ${g} g`,
    }
  }

  const sides = SIDES.map((f) => [f, given(p[f])] as const).filter(([, n]) => n !== null) as [ParcelField, number][]
  if (sides.length && sides.every(([, n]) => n < 1)) {
    for (const [f, n] of sides) {
      const cm = round1(n * 100)
      out[f] = {
        message: `${SIDE_NAME[f]} is in centimetres. ${n} cm is too small: for ${n} m enter ${cm}.`,
        suggestion: cm,
        suggestionLabel: `Use ${cm} cm`,
      }
    }
  }
  return out
}

/**
 * A light, flat parcel (a swatch envelope: 35 g, 31 x 15 x 0.5 cm). Booking
 * a courier for it usually costs more than the partner posting it at the
 * post office, so the form suggests Self-ship (2026-12-15). India Post
 * booking through us waits on the contract; until then the partner posts it.
 */
export const SMALL_PARCEL_MAX_GRAMS = 500
export const SMALL_PARCEL_MAX_THIN_SIDE_CM = 2

export function isSmallFlatParcel(parcel: Partial<Record<ParcelField, unknown>> | null | undefined): boolean {
  const p = parcel ?? {}
  if (Object.keys(parcelUnitIssues(p)).length) return false
  const w = given(p.weight_grams)
  if (w === null || w > SMALL_PARCEL_MAX_GRAMS) return false
  const sides = SIDES.map((f) => given(p[f])).filter((n): n is number => n !== null)
  return sides.length > 0 && Math.min(...sides) <= SMALL_PARCEL_MAX_THIN_SIDE_CM
}
