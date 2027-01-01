import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createShippingOptionsWorkflow } from "@medusajs/medusa/core-flows"

/**
 * #3004 — a SAMPLE (swatch set) that a maker ships for a seller goes abroad
 * by letter post, not by courier.
 *
 * A drop-ship point carries one "Courier cost" option for the maker's own
 * country, so a seller's sample switched to "ships from the maker" could not
 * be bought from anywhere else (order #5027, a swatch set to Slovenia, was
 * placed by hand on 2026-12-22). The seller's own "Sample post (letter)"
 * option stays behind on the seller's profile.
 *
 * The bridge: when the product is a sample, it moves onto the maker's SAMPLES
 * drop-ship profile (so a flat letter rate is never offered on 12 m of
 * fabric), and the seller's own letter option is copied onto the maker's
 * point: same name, prices and countries, in a second zone there. The maker's
 * own country stays on the courier option.
 *
 * One letter option per point: the first seller's is copied, later sellers
 * of the same maker's samples reuse it.
 */

export const DROPSHIP_LETTER_ZONE_PREFIX = "Drop-ship letter zone"
export const DROPSHIP_LETTER_OPTION_CODE_PREFIX = "dropship-letter-"
const MANUAL_PROVIDER = "manual_manual"
/** stock_location.metadata key that marks a drop-ship point (twin of `DROPSHIP_POINT_KEY`). */
const POINT_KEY = "dropship_supplier_partner_id"

// ── pure ────────────────────────────────────────────────────────────────────

export function dropshipSampleProfileName(supplierName: string, supplierId: string): string {
  return `Drop-ship samples · ${supplierName} (${supplierId.slice(-6)})`
}

export function isLetterZone(zone: { name?: string | null } | null | undefined): boolean {
  return String(zone?.name ?? "").startsWith(DROPSHIP_LETTER_ZONE_PREFIX)
}

/**
 * The point's home zone (the maker's country, courier). A point has two
 * zones once it posts samples, and their order is not promised, so it is
 * never "the first zone".
 */
export function pickHomeZone<T extends { name?: string | null }>(zones: T[] | null | undefined): T | null {
  return (zones || []).find((z) => !isLetterZone(z)) ?? null
}

export function pickLetterZone<T extends { name?: string | null }>(zones: T[] | null | undefined): T | null {
  return (zones || []).find((z) => isLetterZone(z)) ?? null
}

const ruleIs = (rules: any[] | null | undefined, attribute: string, value: string) =>
  (rules || []).some((r) => r?.attribute === attribute && String(r?.value).replace(/"/g, "") === value)

/** An option a buyer can pick at checkout: flat, hand-shipped, shown in the store, not a return. */
export function isSellerLetterOption(o: any): boolean {
  return (
    o?.provider_id === MANUAL_PROVIDER &&
    o?.price_type === "flat" &&
    ruleIs(o?.rules, "enabled_in_store", "true") &&
    !ruleIs(o?.rules, "is_return", "true")
  )
}

export type LetterSource = {
  id: string
  name: string
  type: { label: string; description: string | null } | null
  countries: string[]
}

/**
 * The seller's own letter option to copy: on the product's previous profile,
 * at one of the seller's own locations (never another maker's point), and
 * reaching at least one country besides the maker's own. Oldest id first.
 */
export function pickSellerLetterOption(
  locations: any[],
  previousProfileId: string | null,
  homeCountry: string
): LetterSource | null {
  if (!previousProfileId) return null
  const home = homeCountry.toLowerCase()
  const found: LetterSource[] = []
  for (const loc of locations || []) {
    if ((loc?.metadata as any)?.[POINT_KEY]) continue
    for (const set of loc?.fulfillment_sets || []) {
      if (set?.type && set.type !== "shipping") continue
      for (const zone of set?.service_zones || []) {
        const countries = Array.from(
          new Set(
            (zone?.geo_zones || [])
              .filter((g: any) => !g?.type || g.type === "country")
              .map((g: any) => String(g?.country_code || "").toLowerCase())
              .filter((c: string) => c && c !== home)
          )
        ) as string[]
        if (!countries.length) continue
        for (const o of zone?.shipping_options || []) {
          if (o?.shipping_profile_id !== previousProfileId || !isSellerLetterOption(o)) continue
          found.push({
            id: o.id,
            name: o.name,
            type: o.type ? { label: o.type.label, description: o.type.description ?? null } : null,
            countries: countries.sort(),
          })
        }
      }
    }
  }
  return found.sort((a, b) => a.id.localeCompare(b.id))[0] ?? null
}

/** Plain prices only: a price with rules (per region, per cart total) is not copied. */
export function copyablePrices(prices: any[] | null | undefined): Array<{ amount: number; currency_code: string }> {
  const seen = new Set<string>()
  const out: Array<{ amount: number; currency_code: string }> = []
  for (const p of prices || []) {
    const currency = String(p?.currency_code || "").toLowerCase()
    // `Number(null)` is 0: a price with no amount must not become free post.
    if (p?.amount === null || p?.amount === undefined || p?.amount === "") continue
    const amount = Number(p.amount)
    if (!currency || !Number.isFinite(amount) || amount < 0) continue
    if ((p?.price_rules || []).length || Number(p?.rules_count) > 0) continue
    if (seen.has(currency)) continue
    seen.add(currency)
    out.push({ amount, currency_code: currency })
  }
  return out
}

// ── container ───────────────────────────────────────────────────────────────

export type SamplePostResult = {
  status: "added" | "existing" | "none"
  /** Why nothing was added, in the seller's words. */
  reason: string | null
  option_name: string | null
  countries: number
}

/**
 * Give the maker's point a letter option for the samples profile, copied from
 * the seller's own. Idempotent: an existing letter option on that profile at
 * the point is kept as it is, whoever's it was copied from.
 */
export async function ensureSamplePostOption(
  container: any,
  args: {
    point_id: string
    sample_profile_id: string
    seller_channel_id: string
    previous_profile_id: string | null
    home_country: string
  }
): Promise<SamplePostResult> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const fulfillment: any = container.resolve(Modules.FULFILLMENT)
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)

  const { data: points } = await query.graph({
    entity: "stock_location",
    fields: [
      "id",
      "fulfillment_providers.id",
      "fulfillment_sets.id",
      "fulfillment_sets.type",
      "fulfillment_sets.service_zones.id",
      "fulfillment_sets.service_zones.name",
      "fulfillment_sets.service_zones.geo_zones.country_code",
      "fulfillment_sets.service_zones.shipping_options.id",
      "fulfillment_sets.service_zones.shipping_options.name",
      "fulfillment_sets.service_zones.shipping_options.provider_id",
      "fulfillment_sets.service_zones.shipping_options.shipping_profile_id",
    ],
    filters: { id: args.point_id },
  })
  const point = points?.[0]
  const set = (point?.fulfillment_sets || []).find((s: any) => s?.type === "shipping")
  if (!set?.id) return { status: "none", reason: "The maker's shipping point is not set up yet.", option_name: null, countries: 0 }

  let letterZone: any = pickLetterZone(set.service_zones)
  const existing = (letterZone?.shipping_options || []).find(
    (o: any) => o?.shipping_profile_id === args.sample_profile_id && o?.provider_id === MANUAL_PROVIDER
  )
  if (existing) {
    return {
      status: "existing",
      reason: null,
      option_name: existing.name ?? null,
      countries: (letterZone.geo_zones || []).length,
    }
  }

  const { data: channels } = await query.graph({
    entity: "sales_channel",
    fields: [
      "id",
      "stock_locations.id",
      "stock_locations.metadata",
      "stock_locations.fulfillment_sets.type",
      "stock_locations.fulfillment_sets.service_zones.id",
      "stock_locations.fulfillment_sets.service_zones.geo_zones.country_code",
      "stock_locations.fulfillment_sets.service_zones.geo_zones.type",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.id",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.name",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.provider_id",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.price_type",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.shipping_profile_id",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.rules.attribute",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.rules.value",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.type.label",
      "stock_locations.fulfillment_sets.service_zones.shipping_options.type.description",
    ],
    filters: { id: args.seller_channel_id },
  })
  const source = pickSellerLetterOption(
    channels?.[0]?.stock_locations || [],
    args.previous_profile_id,
    args.home_country
  )
  if (!source) {
    return {
      status: "none",
      reason:
        "Your store has no flat-rate post option for samples abroad, so buyers outside the maker's country cannot order this sample yet.",
      option_name: null,
      countries: 0,
    }
  }

  const { data: priced } = await query.graph({
    entity: "shipping_option",
    fields: ["id", "prices.amount", "prices.currency_code", "prices.rules_count", "prices.price_rules.id"],
    filters: { id: source.id },
  })
  const prices = copyablePrices(priced?.[0]?.prices)
  if (!prices.length) {
    return {
      status: "none",
      reason: `"${source.name}" has no plain price to copy, so it was not added at the maker's.`,
      option_name: source.name,
      countries: 0,
    }
  }

  if (!(point.fulfillment_providers || []).some((p: any) => p?.id === MANUAL_PROVIDER)) {
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: args.point_id },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: MANUAL_PROVIDER },
    })
  }

  const suffix = args.point_id.slice(-8)
  if (!letterZone) {
    const created = await fulfillment.createServiceZones({
      name: `${DROPSHIP_LETTER_ZONE_PREFIX} (${suffix})`,
      fulfillment_set_id: set.id,
      geo_zones: source.countries.map((country_code) => ({ type: "country", country_code })),
    })
    letterZone = Array.isArray(created) ? created[0] : created
  }

  await createShippingOptionsWorkflow(container).run({
    input: [
      {
        name: source.name,
        service_zone_id: letterZone.id,
        shipping_profile_id: args.sample_profile_id,
        provider_id: MANUAL_PROVIDER,
        price_type: "flat",
        prices,
        data: { copied_from_shipping_option_id: source.id },
        type: {
          label: source.type?.label || "Sample post",
          description: source.type?.description || "Small samples sent by letter post, straight from the maker",
          code: `${DROPSHIP_LETTER_OPTION_CODE_PREFIX}${suffix}`,
        },
        rules: [
          { attribute: "enabled_in_store", value: "true", operator: "eq" },
          { attribute: "is_return", value: "false", operator: "eq" },
        ],
      },
    ] as any,
  })
  return { status: "added", reason: null, option_name: source.name, countries: source.countries.length }
}
