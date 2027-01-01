import { PARTNER_CAPABILITY_MODULE } from "../modules/partner_capability"
import { normalizeProductType } from "../modules/designs/lib/product-type"

/**
 * A maker's rate can hang on a sample: "stitching, 560" was said of a shirt,
 * "stitching, 3,900" of a jacket. Asked about a shirt, only the shirt's rate is
 * their price. A rate with no sample, or one whose sample names no product, is
 * a general one: it counts where the maker has no rate for that very product.
 */
type Rate = { partner_id?: string | null; technique?: string | null; sample_id?: string | null; status?: string | null; kind?: string | null }

/** PURE. "Shirts" and "shirt" are one product; "t-shirt" and "shirt" are not. */
export const sameProduct = (a: unknown, b: unknown): boolean => {
  const key = (v: unknown) => normalizeProductType(v)?.replace(/(ss|sh|ch|x)es$/, "$1").replace(/([^s])s$/, "$1") ?? null
  return key(a) !== null && key(a) === key(b)
}

/** PURE. `typeOf`: the product each sample shows. */
export function pickRatesForProduct<T extends Rate>(rates: T[], productType: string, typeOf: Map<string, string | null>): T[] {
  const typeOfRate = (r: T) => normalizeProductType(r.sample_id ? typeOf.get(r.sample_id) : null)
  // Per meaning too (#2608): our own price for a shirt must not hide the maker's general one.
  const line = (r: T) => `${r.partner_id}:${r.technique}:${r.kind ?? ""}`
  const isFor = (r: T) => sameProduct(typeOfRate(r), productType)
  // A figure we only derived never pushes the maker's own general price aside.
  const own = new Set(rates.filter((r) => isFor(r) && (r.status ?? "confirmed") === "confirmed").map(line))
  return rates.filter((r) => isFor(r) || (!typeOfRate(r) && !own.has(line(r))))
}

/** The rates that say something about this product. No product asked about: all of them. */
export async function ratesForProduct<T extends Rate>(container: any, rates: T[], productType: string | null | undefined): Promise<T[]> {
  if (!normalizeProductType(productType)) return rates
  return pickRatesForProduct(rates, productType as string, await productOfSamples(container, rates))
}

/** The product each of these rates' samples shows. */
export async function productOfSamples(container: any, rates: Rate[]): Promise<Map<string, string | null>> {
  const ids = Array.from(new Set(rates.map((r) => r.sample_id).filter(Boolean))) as string[]
  const samples: any[] = ids.length
    ? await container.resolve(PARTNER_CAPABILITY_MODULE).listPartnerCapabilitySamples({ id: ids }, { select: ["id", "product_type"], take: null })
    : []
  return new Map(samples.map((s) => [s.id, s.product_type ?? null]))
}
