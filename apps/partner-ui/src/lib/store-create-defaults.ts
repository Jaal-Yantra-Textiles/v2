/**
 * Defaults and checks for the "Create your store" form (#2008).
 *
 * The first version of that form defaulted the country to "US" and collected
 * no phone number, so a partner in India who skipped the box got a pickup
 * address in the United States with no contact number. Neither is noticed until
 * a courier refuses the pickup.
 */
import { countries } from "./data/countries"

const KNOWN = new Set(countries.map((c) => c.iso_2.toLowerCase()))

/**
 * The country the form starts on: the one on the partner's profile when it is
 * a real country, otherwise India (where most partners are). Lower-case ISO2,
 * which is what the country picker holds.
 */
export function defaultStoreCountry(profileCountry?: string | null): string {
  const code = (profileCountry || "").trim().toLowerCase()
  return KNOWN.has(code) ? code : "in"
}

/**
 * A number a courier could call: optional "+", then 6 to 20 digits with
 * spaces, dashes or brackets between them. Kept in step with the backend
 * validator on POST /partners/stores.
 */
export function isPickupPhone(value: string): boolean {
  const v = value.trim()
  if (!/^\+?[0-9][0-9 ()-]{5,19}$/.test(v)) return false
  return v.replace(/\D/g, "").length >= 6
}
