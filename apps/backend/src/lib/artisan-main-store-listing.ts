import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  createShippingOptionsWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"

import partnerProductLink from "../links/partner-product"
import { PARTNER_ONBOARDING_PROFILE_MODULE } from "../modules/partner-onboarding-profile"
import { resolvePartnerHomeLocationById } from "../api/partners/lib/partner-home-location"
import { resolveCoreSalesChannelId } from "../subscribers/lib/resolve-core-sales-channel"
import {
  DROPSHIP_POINT_KEY,
  type DropshipState,
  ensureLevels,
  ensureProfile,
  pickDropshipPoint,
  readDropshipState,
} from "./dropship"
import { DEFAULT_SUPPLIER_PAY, normalizeSupplierPayRule, type SupplierPayRule } from "./dropship-supplier-pay-rule"
import { FX_RATES_MODULE } from "../modules/fx_rates"

/**
 * #859 + #2732 — put a `core_channel_listing` artisan's products on the MAIN
 * store, shipped by the artisan herself, paid out through the drop-ship rails.
 *
 * First case: Le Ciricotte (Italy). The #859 approve → cross-list path only
 * added the core channel, and never solved where the parcel ships from or how
 * the artisan is paid for a sale on OUR store (a main-store order resolves no
 * partner, so no fee or payout accrues). The drop-ship machinery already does
 * both, so this builds the same three things `enableDropship` does, for the
 * main channel instead of a producer's:
 *
 *  1. a drop-ship profile for the artisan, which the product moves onto;
 *  2. a POINT at the artisan's address (never her own warehouse: that carries
 *     her own-store options on the shared partner profile, which would leak
 *     onto the main store) — with two FLAT, manual zones she ships herself:
 *     her own country, and every other country the main store sells to;
 *  3. the point linked to the main sales channel.
 *
 * The product's `metadata.dropship` then names her as the supplier with a CUT
 * (JYT keeps `cut_percent`, she gets the rest). From there the existing flow
 * runs: she sees the order under "Ship for sellers", accepting locks her pay,
 * and it appears in the payable drop-ship list. She books her own courier; the
 * AWB is attached by staff (external AWB).
 *
 * Idempotent: everything is found before it is made, and `dryRun` makes nothing.
 */

export type ArtisanListingInput = {
  partner_id: string
  /** Products to list; default every product the partner owns (partner-product link). */
  product_ids?: string[]
  /** Flat rate inside the artisan's own country, in `home_currency`. */
  domestic_amount: number
  /** Flat rate to every other country, in `home_currency`. */
  international_amount: number
  /** Fixed amounts for named currencies (e.g. { inr: 3200 }); others are converted. */
  international_overrides?: Record<string, number>
  /** JYT's cut, percent (15–20). */
  cut_percent: number
}

export type ArtisanListingStep = { step: string; detail: string; done: boolean }

export type CurrencyRate = (from: string, to: string) => Promise<number>

// ── pure ────────────────────────────────────────────────────────────────────

/** PURE — every country the store's regions sell to, minus the artisan's own. */
export function internationalCountries(regions: any[], homeCountry: string): string[] {
  const home = homeCountry.toLowerCase()
  const all = new Set<string>()
  for (const r of regions || []) {
    for (const c of r?.countries || []) {
      const code = String(c?.iso_2 || "").toLowerCase()
      if (code && code !== home) all.add(code)
    }
  }
  return [...all].sort()
}

/** PURE — round a converted shipping price up to a friendly whole number. */
export function roundShippingPrice(amount: number): number {
  if (!(amount > 0)) return 0
  if (amount >= 10000) return Math.ceil(amount / 100) * 100
  if (amount >= 1000) return Math.ceil(amount / 10) * 10
  return Math.ceil(amount)
}

/** The currencies a set of regions charges in. */
export function regionCurrencies(regions: any[]): string[] {
  return [...new Set((regions || []).map((r: any) => String(r?.currency_code || "").toLowerCase()).filter(Boolean))].sort()
}

/**
 * The international option's price per currency: the home amount as is, any
 * override as given, every other region currency converted and rounded up.
 */
export async function internationalPrices(
  currencies: string[],
  homeCurrency: string,
  amount: number,
  overrides: Record<string, number>,
  rate: CurrencyRate
): Promise<Array<{ currency_code: string; amount: number }>> {
  const home = homeCurrency.toLowerCase()
  const out: Array<{ currency_code: string; amount: number }> = []
  for (const cur of currencies) {
    if (cur === home) out.push({ currency_code: cur, amount })
    else if (overrides[cur] != null) out.push({ currency_code: cur, amount: Number(overrides[cur]) })
    else out.push({ currency_code: cur, amount: roundShippingPrice(amount * (await rate(home, cur))) })
  }
  if (!out.some((p) => p.currency_code === home)) out.unshift({ currency_code: home, amount })
  return out
}

// ── container ───────────────────────────────────────────────────────────────

export async function listArtisanOnMainStore(
  container: any,
  input: ArtisanListingInput,
  opts: { dryRun?: boolean; rate?: CurrencyRate } = {}
): Promise<{ steps: ArtisanListingStep[]; point_id: string | null; profile_id: string | null; state: DropshipState | null }> {
  const dry = !!opts.dryRun
  const steps: ArtisanListingStep[] = []
  const note = (step: string, detail: string, done = !dry) => steps.push({ step, detail, done })
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const pay: SupplierPayRule = normalizeSupplierPayRule({ mode: "cut", cut_percent: input.cut_percent })

  // Who, and is she a core-channel artisan?
  const { data: partners } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "status", "currency_code", "country_code"],
    filters: { id: input.partner_id },
  })
  const partner = partners?.[0]
  if (!partner || partner.status !== "active") {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Partner ${input.partner_id} is not an active partner`)
  }
  const profileSvc: any = container.resolve(PARTNER_ONBOARDING_PROFILE_MODULE)
  const onboarding = await profileSvc.findByPartner(partner.id)
  if (onboarding?.selling_mode !== "core_channel_listing") {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${partner.name} did not choose to sell through the main store (selling_mode is ${onboarding?.selling_mode ?? "unset"}).`
    )
  }

  const coreChannelId = await resolveCoreSalesChannelId(container)
  if (!coreChannelId) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "No core sales channel configured (CORE_SALES_CHANNEL_ID)")
  note("main channel", coreChannelId, true)

  // Her address.
  const home = await resolvePartnerHomeLocationById(container, partner.id)
  if (!home.location_id) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${partner.name} has no warehouse address`)
  const { data: homes } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "address.*"],
    filters: { id: home.location_id },
  })
  const warehouse = homes?.[0]
  const addr = warehouse?.address || {}
  if (!addr.address_1 || !addr.city || !addr.postal_code || !addr.country_code) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `${partner.name}'s warehouse needs an address line, city, postcode and country`)
  }
  const homeCountry = String(addr.country_code).toLowerCase()
  const homeCurrency = String(partner.currency_code || "eur").toLowerCase()

  // Which products.
  let productIds = input.product_ids?.filter(Boolean) ?? []
  if (!productIds.length) {
    const { data: owned } = await query.graph({
      entity: partnerProductLink.entryPoint,
      fields: ["product_id"],
      filters: { partner_id: partner.id },
    })
    productIds = [...new Set((owned || []).map((r: any) => r.product_id).filter(Boolean))] as string[]
  }
  if (!productIds.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, `${partner.name} owns no products`)
  const { data: products } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "title",
      "status",
      "metadata",
      "shipping_profile.id",
      "sales_channels.id",
      "variants.inventory_items.inventory_item_id",
    ],
    filters: { id: productIds },
  })
  for (const p of products || []) {
    if (p.status !== "published") throw new MedusaError(MedusaError.Types.INVALID_DATA, `${p.title} is ${p.status}, not published`)
  }

  // Prices.
  const { data: regions } = await query.graph({ entity: "region", fields: ["id", "currency_code", "countries.iso_2"] })
  const intlCountries = internationalCountries(regions, homeCountry)
  const rate: CurrencyRate =
    opts.rate ??
    (async (from, to) => {
      const fx: any = container.resolve(FX_RATES_MODULE)
      return Number(await fx.getRate(from, to))
    })
  const intlPrices = await internationalPrices(
    regionCurrencies(regions),
    homeCurrency,
    input.international_amount,
    Object.fromEntries(Object.entries(input.international_overrides || {}).map(([k, v]) => [k.toLowerCase(), v])),
    rate
  )
  const domesticPrices = [{ currency_code: homeCurrency, amount: input.domestic_amount }]

  // 1. Profile.
  const fulfillment: any = container.resolve(Modules.FULFILLMENT)
  const existingProfiles = await fulfillment.listShippingProfiles({ type: "dropship" })
  let profileId: string | null =
    existingProfiles.find((p: any) => p?.metadata?.supplier_partner_id === partner.id && p?.metadata?.samples !== true)?.id ?? null
  if (!profileId) {
    if (!dry) profileId = await ensureProfile(container, { id: partner.id, name: partner.name })
    note("shipping profile", profileId ? `created ${profileId}` : `would create "Drop-ship · ${partner.name}"`)
  } else note("shipping profile", `exists ${profileId}`, true)

  // 2. Point at her address.
  const stockLocations: any = container.resolve(Modules.STOCK_LOCATION)
  const allLocs = await stockLocations.listStockLocations({}, { select: ["id", "metadata", "created_at"] })
  let point = pickDropshipPoint(allLocs, partner.id)
  if (!point) {
    if (!dry) {
      point = await stockLocations.createStockLocations({
        name: `${partner.name} · main store`,
        address: {
          address_1: addr.address_1,
          address_2: addr.address_2 ?? null,
          city: addr.city,
          province: addr.province ?? null,
          postal_code: addr.postal_code,
          country_code: addr.country_code,
          phone: addr.phone ?? null,
        },
        metadata: { [DROPSHIP_POINT_KEY]: partner.id, supplier_warehouse_id: warehouse.id, artisan_main_store: true },
      })
    }
    note("point", point ? `created ${point.id}` : `would create "${partner.name} · main store" at ${addr.address_1}, ${addr.city}`)
  } else note("point", `exists ${point.id}`, true)

  // 3. Zones + flat options she ships herself.
  if (point && profileId) {
    await ensureFlatZones(container, point.id, profileId, {
      homeCountry,
      intlCountries,
      domesticPrices,
      intlPrices,
      partnerName: partner.name,
      dryRun: dry,
      note,
    })
  } else {
    note("zones", `would create Domestic (${homeCountry.toUpperCase()}) ${JSON.stringify(domesticPrices)} and International (${intlCountries.length} countries) ${JSON.stringify(intlPrices)}`)
  }

  // 4. Point ↔ main channel.
  if (point && !dry) {
    await linkSalesChannelsToStockLocationWorkflow(container).run({ input: { id: point.id, add: [coreChannelId], remove: [] } })
  }
  note("point on main channel", point ? `${point.id} ↔ ${coreChannelId}` : "would link the point to the main channel")

  // 5. Products: stock at the point, main channel, drop-ship state.
  let lastState: DropshipState | null = null
  for (const p of products || []) {
    const itemIds = [
      ...new Set(
        (p.variants || []).flatMap((v: any) => (v.inventory_items || []).map((i: any) => i.inventory_item_id)).filter(Boolean)
      ),
    ] as string[]
    const previous = readDropshipState(p.metadata)
    const state: DropshipState = {
      supplier_partner_id: partner.id,
      supplier_name: partner.name,
      location_id: point?.id ?? "(new point)",
      shipping_profile_id: profileId ?? "(new profile)",
      previous_shipping_profile_id:
        previous?.previous_shipping_profile_id ??
        (p.shipping_profile?.id && p.shipping_profile.id !== profileId ? p.shipping_profile.id : null),
      enabled_at: previous?.enabled_at ?? new Date().toISOString(),
      supplier_pay: pay ?? DEFAULT_SUPPLIER_PAY,
    }
    lastState = state
    const onMain = (p.sales_channels || []).some((c: any) => c?.id === coreChannelId)
    if (!dry && point && profileId) {
      await ensureLevels(container, point.id, itemIds)
      await updateProductsWorkflow(container).run({
        input: {
          selector: { id: p.id },
          update: {
            shipping_profile_id: profileId,
            metadata: { ...(p.metadata || {}), dropship: state },
            ...(onMain ? {} : { sales_channels: [...(p.sales_channels || []).map((c: any) => ({ id: c.id })), { id: coreChannelId }] }),
          },
        } as any,
      })
    }
    note(
      `product ${p.id}`,
      `${p.title}: profile → drop-ship, stock level at the point, ${onMain ? "already on" : "added to"} the main channel, JYT keeps ${pay.mode === "cut" ? pay.cut_percent : "?"}%`
    )
  }

  return { steps, point_id: point?.id ?? null, profile_id: profileId, state: lastState }
}

async function ensureFlatZones(
  container: any,
  pointId: string,
  profileId: string,
  a: {
    homeCountry: string
    intlCountries: string[]
    domesticPrices: Array<{ currency_code: string; amount: number }>
    intlPrices: Array<{ currency_code: string; amount: number }>
    partnerName: string
    dryRun: boolean
    note: (step: string, detail: string, done?: boolean) => void
  }
) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const fulfillment: any = container.resolve(Modules.FULFILLMENT)
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const { data } = await query.graph({
    entity: "stock_location",
    fields: [
      "id",
      "fulfillment_providers.id",
      "fulfillment_sets.id",
      "fulfillment_sets.type",
      "fulfillment_sets.service_zones.id",
      "fulfillment_sets.service_zones.name",
      "fulfillment_sets.service_zones.shipping_options.id",
      "fulfillment_sets.service_zones.shipping_options.shipping_profile_id",
    ],
    filters: { id: pointId },
  })
  const loc = data?.[0] || {}
  const suffix = pointId.slice(-8)

  if (!(loc.fulfillment_providers || []).some((p: any) => p?.id === "manual_manual")) {
    if (!a.dryRun) {
      await link.create({
        [Modules.STOCK_LOCATION]: { stock_location_id: pointId },
        [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
      })
    }
    a.note("manual provider", `point ${pointId} ↔ manual_manual`)
  }

  let set = (loc.fulfillment_sets || []).find((s: any) => s?.type === "shipping")
  if (!set) {
    if (a.dryRun) {
      a.note("zones", `would create Domestic (${a.homeCountry.toUpperCase()}) and International (${a.intlCountries.length} countries)`)
    } else {
      set = await fulfillment.createFulfillmentSets({
        name: `Artisan ${a.partnerName} (${suffix})`,
        type: "shipping",
        service_zones: [
          { name: `Domestic (${suffix})`, geo_zones: [{ country_code: a.homeCountry, type: "country" }] },
          {
            name: `International (${suffix})`,
            geo_zones: a.intlCountries.map((c) => ({ country_code: c, type: "country" })),
          },
        ],
      })
      await link.create({
        [Modules.STOCK_LOCATION]: { stock_location_id: pointId },
        [Modules.FULFILLMENT]: { fulfillment_set_id: set.id },
      })
      const sets = await fulfillment.listFulfillmentSets({ id: set.id }, { relations: ["service_zones", "service_zones.shipping_options"] })
      set = sets?.[0] ?? set
      a.note("zones", `created Domestic (${a.homeCountry.toUpperCase()}) and International (${a.intlCountries.length} countries)`)
    }
  } else a.note("zones", `exist on ${set.id}`, true)

  const zones: any[] = set?.service_zones || []
  const domestic = zones.find((z) => String(z?.name || "").startsWith("Domestic"))
  const intl = zones.find((z) => String(z?.name || "").startsWith("International"))
  const wanted = [
    {
      zone: domestic,
      label: "Standard shipping",
      description: `Shipped by ${a.partnerName} from ${a.homeCountry.toUpperCase()}`,
      code: `artisan-domestic-${suffix}`,
      prices: a.domesticPrices,
    },
    {
      zone: intl,
      label: "International shipping",
      description: `Shipped by ${a.partnerName} from ${a.homeCountry.toUpperCase()}`,
      code: `artisan-international-${suffix}`,
      prices: a.intlPrices,
    },
  ]
  for (const w of wanted) {
    const has = (w.zone?.shipping_options || []).some((o: any) => o?.shipping_profile_id === profileId)
    if (has) {
      a.note(`option ${w.label}`, "exists", true)
      continue
    }
    if (!a.dryRun && w.zone?.id) {
      await createShippingOptionsWorkflow(container).run({
        input: [
          {
            name: w.label,
            service_zone_id: w.zone.id,
            shipping_profile_id: profileId,
            provider_id: "manual_manual",
            price_type: "flat",
            prices: w.prices,
            data: {},
            type: { label: w.label, description: w.description, code: w.code },
            rules: [
              { attribute: "enabled_in_store", value: "true", operator: "eq" },
              { attribute: "is_return", value: "false", operator: "eq" },
            ],
          },
        ] as any,
      })
    }
    a.note(`option ${w.label}`, w.prices.map((p) => `${p.currency_code} ${p.amount}`).join(", "))
  }
}
