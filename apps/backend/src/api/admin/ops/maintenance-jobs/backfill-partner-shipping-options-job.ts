import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { createShippingOptionsWorkflow } from "@medusajs/medusa/core-flows"
import { z } from "@medusajs/framework/zod"

import { INDIA_POST_STORE_PROVIDER, indiaPostStoreOption } from "../../../../lib/india-post/store-parcel"
import { makeShippingProfileForLocation } from "../../../../lib/partner-shipping-profile"
import type { MaintenanceChange, MaintenanceJob, MaintenanceJobResult } from "./registry"

/**
 * #457 Data Plumbing — backfill partner storefront shipping coverage (#954/#649).
 *
 * Guarded, UI-runnable, ops_audit-tracked version of
 * `src/scripts/backfill-partner-shipping-options.ts`. Reconciles every partner
 * store location to a two-zone matrix so overseas buyers can check out:
 *
 *   Domestic (India)  → [in]              manual (flat, tiered) + Delhivery (calculated)
 *   International      → all non-IN region manual (flat per-currency, tiered) + DHL (calculated)
 *
 * WHY per-location NAME + type.code SUFFIX (critical):
 *   Shipping option `name` and shipping_option_type `code` collide globally
 *   when reused verbatim across locations — the second partner location fails
 *   to provision. Every created fulfillment-set / service-zone / shipping-option
 *   name and every shipping_option_type code is suffixed with the location's
 *   short id (`· ab12cd34`) so they are globally unique. Idempotency does NOT
 *   depend on the suffix (options dedup by provider_id per zone, zones by geo),
 *   so the suffix is free to be unique-per-location.
 *
 * Carrier tiers are gated on the provider being registered/enabled in this env
 * (Delhivery = India, DHL = international). If a carrier isn't enabled its option
 * is skipped; the manual tier always runs. Re-run after wiring a carrier's creds.
 *
 * Dry-run previews every set/zone/option it would create without persisting.
 */

/** Hard cap on partner stores scanned in one call. */
export const MAX_SHIPPING_BACKFILL_SCAN = 5000

const DOMESTIC_ZONE_NAME = "Domestic (India)"
const INTL_ZONE_NAME = "International"
const INDIA_CC = "in"

const MANUAL_PROVIDER = "manual_manual"
const DHL_PROVIDER = "dhl-express_dhl-express"
const DELHIVERY_PROVIDER = "delhivery_delhivery"

/**
 * REAL flat manual rates (major currency units), keyed by region currency.
 * `base` is the default shipping amount; free shipping applies to a BAND —
 * `item_total >= freeAbove` AND `item_total <= freeUpTo` — not to an open-ended
 * tail. Domestic is India (INR); everything else is a true cross-border rate.
 * `usd` is the fallback for unlisted currencies.
 *
 * 🔴 `freeUpTo` exists because a `gte` threshold cannot exclude bulk: a B2B
 * consignment is LARGER than a retail basket, so it clears the bar harder, not
 * less. Free shipping written as "over X" therefore applies in full to a
 * seven-figure order.
 *
 * ## Domestic is deliberately UNCAPPED
 *
 * Founder call, 21 Aug 2026: domestic keeps its open-ended free tier. Indian
 * domestic freight is ₹99-scale, so absorbing it on a large order is a rounding
 * error against the order itself, and capping it would start charging real
 * retail carts that ship free today. `freeUpTo` is therefore OPTIONAL, and its
 * absence is a decision rather than an oversight.
 *
 * ⚠️ The known consequence: a domestic B2B quote shows real freight (the quote
 * estimate skips rule-bound prices — #1430) while the cart still ships free, so
 * the buyer pays LESS than quoted. That direction is a pleasant surprise rather
 * than a dispute, which is why it is acceptable here and would not be if it ran
 * the other way.
 *
 * ## International IS capped
 *
 * Cross-border freight is not a rounding error, and its pricing steps at 5 kg —
 * so an uncapped free tier there is a real loss on exactly the orders most
 * likely to use it. The ceiling is one step (1.2×) above the existing
 * threshold, applied to this table's OWN `freeAbove` ratios so the currencies
 * stay consistent with each other rather than with a spot rate that will have
 * moved by the time anyone reads this.
 */
export const DOMESTIC_MANUAL_RATES: Record<
  string,
  { base: number; freeAbove: number; freeUpTo?: number }
> = {
  // No `freeUpTo` — see "Domestic is deliberately UNCAPPED" above.
  inr: { base: 99, freeAbove: 2999 },
}
export const INTL_MANUAL_RATES: Record<
  string,
  { base: number; freeAbove: number; freeUpTo: number }
> = {
  // Every entry HAS a ceiling. Cross-border freight is not absorbable.
  usd: { base: 39, freeAbove: 350, freeUpTo: 420 },
  eur: { base: 35, freeAbove: 300, freeUpTo: 360 },
  gbp: { base: 30, freeAbove: 275, freeUpTo: 330 },
  aud: { base: 55, freeAbove: 450, freeUpTo: 540 },
  cad: { base: 50, freeAbove: 400, freeUpTo: 480 },
  inr: { base: 3200, freeAbove: 25000, freeUpTo: 30000 },
  idr: { base: 550000, freeAbove: 5000000, freeUpTo: 6000000 },
}

const enabledRule = { attribute: "enabled_in_store", value: "true", operator: "eq" as const }
const notReturnRule = { attribute: "is_return", value: "false", operator: "eq" as const }

const backfillParamsSchema = z.object({
  /** Restrict to a single partner (default: all). */
  partner_id: z.string().min(1).optional(),
  /** Max partner stores to scan in one call. */
  limit: z.number().int().positive().max(MAX_SHIPPING_BACKFILL_SCAN).optional().default(1000),
  /** Also add the India Post checkout option. Off: how store orders are booked is not settled. */
  india_post: z.boolean().optional().default(false),
})

type TieredPrice = { currency_code: string; amount: number; rules?: any[] }

export type ShippingOptionSpec = {
  name: string
  provider_id: string
  price_type: "flat" | "calculated"
  prices: TieredPrice[]
  data: Record<string, unknown>
  typeCode: string
  typeLabel: string
  typeDescription: string
}

/** Short per-location token used to make names/codes globally unique. */
export const locationSuffix = (locationId: string): string =>
  String(locationId).replace(/[^a-zA-Z0-9]/g, "").slice(-8) || "loc"

/**
 * Build the flat tiered price list for a manual option: a default `base` price
 * plus a `0` price gated on the free-shipping tier.
 *
 * 🔑 The upper bound is emitted only when the rate table declares one. An
 * absent `freeUpTo` means the tier is deliberately open-ended (domestic — see
 * the rate table), NOT that a ceiling was forgotten. Defaulting one in here
 * would silently start charging carts that ship free today.
 */
const manualTieredPrices = (
  currencies: string[],
  rates: Record<string, { base: number; freeAbove: number; freeUpTo?: number }>
): TieredPrice[] => {
  const out: TieredPrice[] = []
  for (const cur of currencies) {
    const rate =
      rates[cur] ?? rates["usd"] ?? { base: 39, freeAbove: 350, freeUpTo: 420 }
    out.push({ currency_code: cur, amount: rate.base })

    const rules: any[] = [
      { attribute: "item_total", operator: "gte" as const, value: rate.freeAbove },
    ]
    if (Number.isFinite(rate.freeUpTo)) {
      rules.push({
        attribute: "item_total",
        operator: "lte" as const,
        value: rate.freeUpTo,
      })
    }

    out.push({ currency_code: cur, amount: 0, rules })
  }
  return out
}

/**
 * PURE: the option specs for one location, with per-location name + type.code
 * suffixing and real tiered prices. Exported for unit testing.
 */
export function buildShippingSpecs(args: {
  suffix: string
  intlCurrencies: string[]
}): {
  manualLocal: ShippingOptionSpec
  delhivery: ShippingOptionSpec
  manualIntl: ShippingOptionSpec
  dhl: ShippingOptionSpec
} {
  const s = args.suffix
  return {
    manualLocal: {
      name: `Domestic Shipping · ${s}`,
      provider_id: MANUAL_PROVIDER,
      price_type: "flat",
      prices: manualTieredPrices(["inr"], DOMESTIC_MANUAL_RATES),
      data: {},
      typeCode: `domestic-standard-${s}`,
      typeLabel: "Domestic",
      typeDescription: "Domestic shipping (self-managed / manual)",
    },
    delhivery: {
      name: `Delhivery · ${s}`,
      provider_id: DELHIVERY_PROVIDER,
      price_type: "calculated",
      prices: [],
      data: {},
      typeCode: `delhivery-standard-${s}`,
      typeLabel: "Delhivery",
      typeDescription: "Delhivery — live rates (India)",
    },
    manualIntl: {
      name: `International Shipping · ${s}`,
      provider_id: MANUAL_PROVIDER,
      price_type: "flat",
      prices: manualTieredPrices(args.intlCurrencies, INTL_MANUAL_RATES),
      data: {},
      typeCode: `international-standard-${s}`,
      typeLabel: "International",
      typeDescription: "International shipping (self-managed / manual)",
    },
    dhl: {
      name: `DHL Express Worldwide · ${s}`,
      provider_id: DHL_PROVIDER,
      price_type: "calculated",
      prices: [],
      data: { product_code: "P" },
      typeCode: `dhl-express-worldwide-${s}`,
      typeLabel: "DHL Express",
      typeDescription: "DHL Express Worldwide — live rates",
    },
  }
}

/** Null when there is nothing to do: the store is off, sells nowhere in India, or has it already. */
async function addIndiaPostOption(
  container: any,
  input: { store: any; dry_run: boolean; profileFor: (locationId: string) => Promise<string | undefined> }
): Promise<MaintenanceChange | null> {
  const { default_location_id: locationId, default_sales_channel_id: channelId } = input.store
  if (!locationId || !channelId) return null
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const [{ data: channels }, { data: locations }] = await Promise.all([
    query.graph({ entity: "sales_channel", fields: ["id", "is_disabled"], filters: { id: channelId } }),
    query.graph({
      entity: "stock_locations",
      fields: [
        "id",
        "fulfillment_sets.type",
        "fulfillment_sets.service_zones.id",
        "fulfillment_sets.service_zones.geo_zones.country_code",
        "fulfillment_sets.service_zones.shipping_options.provider_id",
        "fulfillment_providers.id",
      ],
      filters: { id: locationId },
    }),
  ])
  if (!channels[0] || channels[0].is_disabled) return null
  const zones = (locations[0]?.fulfillment_sets || [])
    .filter((s: any) => s?.type === "shipping")
    .flatMap((s: any) => s.service_zones || [])
    .filter((z: any) => z.geo_zones?.some((g: any) => g.country_code === INDIA_CC))
  if (!zones.length) return null
  const has = (z: any) => z.shipping_options?.some((o: any) => o?.provider_id === INDIA_POST_STORE_PROVIDER)
  if (zones.some(has)) return null

  const option = indiaPostStoreOption(locationSuffix(locationId))
  const change = {
    entity: "shipping_option",
    id: locationId,
    field: INDIA_POST_STORE_PROVIDER,
    before: "none",
    after: option.name,
  }
  if (input.dry_run) return change
  if (!locations[0].fulfillment_providers?.some((p: any) => p?.id === INDIA_POST_STORE_PROVIDER)) {
    await container.resolve(ContainerRegistrationKeys.LINK).create({
      [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: INDIA_POST_STORE_PROVIDER },
    })
  }
  // The zone that is India alone, when there is one.
  const zone = zones.find((z: any) => z.geo_zones.length === 1) ?? zones[0]
  await createShippingOptionsWorkflow(container).run({
    input: [
      {
        ...option,
        service_zone_id: zone.id,
        shipping_profile_id: await input.profileFor(locationId),
        rules: [enabledRule, notReturnRule],
      },
    ] as any,
  })
  return change
}

export const backfillPartnerShippingOptionsJob: MaintenanceJob = {
  id: "backfill-partner-shipping-options",
  label: "Backfill partner storefront shipping (domestic + international)",
  description:
    `Provision two shipping zones on every partner store location so overseas buyers can check out: Domestic (India) = manual flat (tiered, free over ₹2999) + Delhivery live rates; International = manual flat per-currency (tiered) + DHL live rates. Carrier tiers only apply when the carrier is enabled (Delhivery/DHL); the manual tier always runs. Names and shipping_option_type codes are suffixed with the location id so they never collide globally across locations. Idempotent — dedups options by provider per zone, reuses the India geo zone. Dry-run previews every set/zone/option without persisting. India Post is left out unless 'india_post' is true: then every store that is on, ours included, gets it in its India zone. Optionally scope to one partner_id; scans up to 'limit' stores (default 1000, max ${MAX_SHIPPING_BACKFILL_SCAN}).`,
  params: [
    {
      name: "partner_id",
      type: "string",
      required: false,
      description: "Restrict the backfill to a single partner (default: all partners)",
    },
    {
      name: "limit",
      type: "number",
      required: false,
      description: `Max partner stores to scan in one call (default 1000, max ${MAX_SHIPPING_BACKFILL_SCAN})`,
    },
    {
      name: "india_post",
      type: "boolean",
      required: false,
      description: "Also add the India Post checkout option to stores that are on (default false)",
    },
  ],
  run: async (container, { dry_run, params }): Promise<MaintenanceJobResult> => {
    const parsed = backfillParamsSchema.safeParse(params)
    if (!parsed.success) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        parsed.error.issues.map((i) => i.message).join("; ")
      )
    }
    const { partner_id, limit, india_post } = parsed.data

    const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
    const remoteLink: any = container.resolve(ContainerRegistrationKeys.LINK)
    const fulfillmentService: any = container.resolve(Modules.FULFILLMENT)

    const changes: MaintenanceChange[] = []
    const errors: Array<{ id: string; message: string }> = []

    // 1. Which fulfillment providers are enabled?
    const { data: providers } = await query.graph({
      entity: "fulfillment_provider",
      fields: ["id", "is_enabled"],
    })
    const enabled = new Set(
      (providers || []).filter((p: any) => p.is_enabled !== false).map((p: any) => p.id)
    )
    if (!enabled.has(MANUAL_PROVIDER)) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        `'${MANUAL_PROVIDER}' fulfillment provider not enabled — cannot provision shipping.`
      )
    }
    const dhlEnabled = enabled.has(DHL_PROVIDER)
    const delhiveryEnabled = enabled.has(DELHIVERY_PROVIDER)
    if (india_post && !enabled.has(INDIA_POST_STORE_PROVIDER)) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "India Post is not set up on this server (INDIA_POST_API_URL and INDIA_POST_API_KEY)."
      )
    }

    // 2. Shipping profile, per location (#1983). Partner locations go on the
    //    partner profile, our own on the house one — never `take: 1`, which
    //    became a coin flip the moment a second profile existed.
    const profileFor = await makeShippingProfileForLocation(container)

    // 3. International coverage from non-India regions.
    const { data: regions } = await query.graph({
      entity: "region",
      fields: ["id", "name", "currency_code", "countries.iso_2"],
    })
    const intlCountries = new Set<string>()
    const intlCurrencies = new Set<string>()
    for (const r of (regions || []) as any[]) {
      const ccs = (r.countries || []).map((c: any) => (c.iso_2 || "").toLowerCase()).filter(Boolean)
      if (ccs.includes(INDIA_CC)) continue
      ccs.forEach((c: string) => intlCountries.add(c))
      if (r.currency_code) intlCurrencies.add(String(r.currency_code).toLowerCase())
    }
    intlCountries.delete(INDIA_CC)
    const intlGeoZones = [...intlCountries].sort().map((cc) => ({ country_code: cc, type: "country" as const }))
    const domesticGeoZones = [{ country_code: INDIA_CC, type: "country" as const }]

    // 4. Partner stores (optionally scoped).
    const partnerGraphArgs: Record<string, unknown> = {
      entity: "partners",
      fields: [
        "id",
        "name",
        "stores.id",
        "stores.name",
        "stores.default_location_id",
        "stores.default_sales_channel_id",
      ],
      pagination: { take: limit },
    }
    if (partner_id) partnerGraphArgs.filters = { id: partner_id }
    const { data: partners } = await query.graph(partnerGraphArgs as any)

    let setsCreated = 0
    let zonesCreated = 0
    let optsCreated = 0
    let skipped = 0

    for (const partner of (partners || []) as any[]) {
      for (const store of (partner.stores || []) as any[]) {
        const locationId = store.default_location_id
        const tag = `${partner.name} / ${store.name}`
        if (!locationId) {
          skipped++
          continue
        }

        try {
          const { data: locs } = await query.graph({
            entity: "stock_locations",
            fields: [
              "id",
              "name",
              "fulfillment_sets.id",
              "fulfillment_sets.type",
              "fulfillment_sets.service_zones.id",
              "fulfillment_sets.service_zones.name",
              "fulfillment_sets.service_zones.geo_zones.country_code",
              "fulfillment_sets.service_zones.shipping_options.provider_id",
              "fulfillment_providers.id",
            ],
            filters: { id: locationId },
          })
          const loc = locs?.[0] as any
          if (!loc) {
            skipped++
            continue
          }

          const suffix = locationSuffix(locationId)
          const specs = buildShippingSpecs({ suffix, intlCurrencies: [...intlCurrencies] })
          const sets = loc.fulfillment_sets || []
          let shippingSet = sets.find((s: any) => s.type === "shipping")

          const linkedProviders = new Set((loc.fulfillment_providers || []).map((p: any) => p.id))
          const ensureProviderLink = async (pid: string) => {
            if (linkedProviders.has(pid)) return
            if (dry_run) return
            try {
              await remoteLink.create({
                [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
                [Modules.FULFILLMENT]: { fulfillment_provider_id: pid },
              })
              linkedProviders.add(pid)
            } catch {
              /* link may already exist — ignore */
            }
          }

          // Create the shipping set if the location has none.
          if (!shippingSet) {
            const nestedZones = [
              { name: `${DOMESTIC_ZONE_NAME} · ${suffix}`, geo_zones: domesticGeoZones },
            ] as any[]
            if (intlGeoZones.length) {
              nestedZones.push({ name: `${INTL_ZONE_NAME} · ${suffix}`, geo_zones: intlGeoZones })
            }
            changes.push({
              entity: "fulfillment_set",
              id: locationId,
              field: "shipping",
              before: "none",
              after: `set + ${nestedZones.length} zone(s)`,
            })
            if (!dry_run) {
              const created = await fulfillmentService.createFulfillmentSets({
                name: `Shipping (${suffix})`,
                type: "shipping",
                service_zones: nestedZones,
              })
              await remoteLink.create({
                [Modules.STOCK_LOCATION]: { stock_location_id: locationId },
                [Modules.FULFILLMENT]: { fulfillment_set_id: created.id },
              })
              shippingSet = created
              setsCreated++
              zonesCreated += nestedZones.length
            }
          }

          const zoneList = (shippingSet?.service_zones || []) as any[]
          const geoSet = (z: any) => new Set((z.geo_zones || []).map((g: any) => g.country_code))

          // Domestic: reuse the zone covering exactly [in]; else by suffixed/base name.
          const domesticZone =
            zoneList.find((z) => {
              const g = geoSet(z)
              return g.size === 1 && g.has(INDIA_CC)
            }) || zoneList.find((z) => String(z.name || "").startsWith(DOMESTIC_ZONE_NAME))

          // International: reuse any zone that covers a non-India country; else by name.
          const intlZone =
            zoneList.find((z) => {
              const g = geoSet(z)
              return g.size > 0 && ![...g].every((c) => c === INDIA_CC)
            }) || zoneList.find((z) => String(z.name || "").startsWith(INTL_ZONE_NAME))

          const ensureZone = async (
            existing: any,
            name: string,
            geo: Array<{ country_code: string; type: "country" }>
          ): Promise<{ id: string; providers: Set<string> } | null> => {
            if (existing) {
              return {
                id: existing.id,
                providers: new Set((existing.shipping_options || []).map((o: any) => o.provider_id)),
              }
            }
            if (!shippingSet) return null
            changes.push({ entity: "service_zone", id: locationId, field: "zone", before: "none", after: name })
            if (dry_run) return null
            const z = await fulfillmentService.createServiceZones({
              name,
              fulfillment_set_id: shippingSet.id,
              geo_zones: geo,
            })
            const zone = Array.isArray(z) ? z[0] : z
            zonesCreated++
            return { id: zone.id, providers: new Set() }
          }

          const domestic = await ensureZone(domesticZone, `${DOMESTIC_ZONE_NAME} · ${suffix}`, domesticGeoZones)
          const intl = intlGeoZones.length
            ? await ensureZone(intlZone, `${INTL_ZONE_NAME} · ${suffix}`, intlGeoZones)
            : null

          const ensureOption = async (
            zone: { id: string; providers: Set<string> } | null,
            spec: ShippingOptionSpec
          ) => {
            if (!zone) return
            if (zone.providers.has(spec.provider_id)) return
            changes.push({
              entity: "shipping_option",
              id: locationId,
              field: spec.provider_id,
              before: "none",
              after: spec.name,
            })
            if (dry_run) return
            await ensureProviderLink(spec.provider_id)
            await createShippingOptionsWorkflow(container).run({
              input: [
                {
                  name: spec.name,
                  price_type: spec.price_type,
                  provider_id: spec.provider_id,
                  service_zone_id: zone.id,
                  shipping_profile_id: await profileFor(locationId),
                  type: { label: spec.typeLabel, description: spec.typeDescription, code: spec.typeCode },
                  prices: spec.prices,
                  data: spec.data,
                  rules: [enabledRule, notReturnRule],
                },
              ] as any,
            })
            zone.providers.add(spec.provider_id)
            optsCreated++
          }

          await ensureOption(domestic, specs.manualLocal)
          if (delhiveryEnabled) await ensureOption(domestic, specs.delhivery)
          await ensureOption(intl, specs.manualIntl)
          if (dhlEnabled) await ensureOption(intl, specs.dhl)
        } catch (err: any) {
          errors.push({ id: `${locationId}`, message: `${tag}: ${err?.message ?? String(err)}` })
        }
      }
    }

    // 5. India Post, only when asked for: on stores that are on, ours included.
    if (india_post) {
      const partnerStores = ((partners || []) as any[]).flatMap((p) => p.stores || []).filter(Boolean)
      let ours: any[] = []
      if (!partner_id) {
        const [{ data: stores }, { data: everyPartner }] = await Promise.all([
          query.graph({
            entity: "store",
            fields: ["id", "name", "default_location_id", "default_sales_channel_id"],
          }),
          query.graph({ entity: "partners", fields: ["id", "stores.id"] }),
        ])
        const theirs = new Set((everyPartner as any[]).flatMap((p) => p.stores || []).map((s: any) => s?.id))
        ours = (stores as any[]).filter((s) => !theirs.has(s.id))
      }
      for (const store of [...partnerStores, ...ours]) {
        try {
          const added = await addIndiaPostOption(container, { store, dry_run, profileFor })
          if (!added) continue
          changes.push(added)
          if (!dry_run) optsCreated++
        } catch (err: any) {
          errors.push({ id: String(store.default_location_id), message: `${store.name}: ${err?.message ?? String(err)}` })
        }
      }
    }

    const verb = dry_run ? "Would create" : "Created"
    const carrierNote = `carriers → delhivery:${delhiveryEnabled ? "on" : "off"} dhl:${dhlEnabled ? "on" : "off"} india-post:${india_post ? "on" : "off"}`
    const summary =
      `${verb} ${setsCreated} set(s), ${zonesCreated} zone(s), ${optsCreated} option(s) across partner locations ` +
      `(${skipped} skipped, ${carrierNote}${errors.length ? `, ${errors.length} error(s)` : ""}).`

    return {
      job_id: backfillPartnerShippingOptionsJob.id,
      dry_run,
      applied: !dry_run && (setsCreated > 0 || zonesCreated > 0 || optsCreated > 0),
      summary,
      changes,
      errors,
    }
  },
}

export default backfillPartnerShippingOptionsJob
