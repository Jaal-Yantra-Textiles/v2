import type { PackedParcel } from "../hooks/api/partner-inquiries"

/** What a maker types for the packed parcel: kilos and centimetres. */
export type ParcelFields = { weight: string; length: string; breadth: string; height: string }

export const EMPTY_PARCEL: ParcelFields = { weight: "", length: "", breadth: "", height: "" }

export const parcelFields = (p: PackedParcel | null | undefined): ParcelFields =>
  p ? { weight: String(p.weight_grams / 1000), length: String(p.length), breadth: String(p.breadth), height: String(p.height) } : EMPTY_PARCEL

/** The parcel to send; null when it is left empty, "partial" when only some of it is there. */
export function readParcel(f: ParcelFields): PackedParcel | null | "partial" {
  const all = [f.weight, f.length, f.breadth, f.height]
  if (all.every((v) => !v.trim())) return null
  const [kg, length, breadth, height] = all.map(Number)
  if (![kg, length, breadth, height].every((n) => n > 0)) return "partial"
  return { weight_grams: Math.round(kg * 1000), length, breadth, height }
}
