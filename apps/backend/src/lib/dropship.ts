import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils"
import {
  createShippingOptionsWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateProductsWorkflow,
} from "@medusajs/medusa/core-flows"

import { resolvePartnerHomeLocationById } from "../api/partners/lib/partner-home-location"
import { ensureCarrierPickup } from "../modules/shipping-providers/carrier-pickups"
import { DELHIVERY_WAREHOUSE_METADATA_KEY } from "../modules/shipping-providers/delhivery/warehouse-name"
import {
  dropshipSampleProfileName,
  ensureSamplePostOption,
  pickHomeZone,
  type SamplePostResult,
} from "./dropship-sample-post"
import { DEFAULT_SUPPLIER_PAY, normalizeSupplierPayRule, type SupplierPayRule } from "./dropship-supplier-pay-rule"
import { PLAN_FEATURE_PRODUCER, partnerHasPlanFeature } from "./partner-plan-features"
import { isSampleProductType } from "./sample-next-steps"

/**
 * #2745 — a producer partner's store sells a SUPPLIER partner's item and the
 * supplier ships it straight to the buyer (first case: order #5024, a quilt).
 *
 * Native Medusa does the work once three things exist:
 *   1. a shipping profile per supplier ("Drop-ship · <supplier>"), which the
 *      product moves onto;
 *   2. a DROP-SHIP POINT: a stock location at the supplier's address that
 *      carries only that profile's "Courier cost" option;
 *   3. that point linked to the producer's sales channel.
 * Checkout then quotes from the supplier's pincode, the fulfilment and the
 * label pickup sit at the supplier, and a mixed cart gets two shipping lines.
 *
 * 🔴 Why a separate point, not the supplier's own warehouse: linking the
 * supplier's warehouse to the producer's channel would also offer the
 * supplier's OTHER options (on the shared partner profile) for the producer's
 * own products — the same leak as linking Dharamshala to a partner channel.
 * The point is never linked to the supplier partner either: a second typed
 * link would make their home warehouse ambiguous (it resolves to nothing).
 */

export const DROPSHIP_PROFILE_TYPE = "dropship"
export const DROPSHIP_PROVIDER = "delhivery_delhivery"
/** stock_location.metadata key that marks a drop-ship point, holding the supplier partner id. */
export const DROPSHIP_POINT_KEY = "dropship_supplier_partner_id"

export type DropshipState = {
  supplier_partner_id: string
  supplier_name: string
  location_id: string
  shipping_profile_id: string
  previous_shipping_profile_id: string | null
  enabled_at: string
  /** What the supplier is paid per order — see `lib/dropship-supplier-pay`. Absent = default cut. */
  supplier_pay?: SupplierPayRule
}

// ── pure ────────────────────────────────────────────────────────────────────

/** Profile names are unique, so the supplier id's tail keeps two "Studio"s apart. */
export function dropshipProfileName(supplierName: string, supplierId: string): string {
  return `Drop-ship · ${supplierName} (${supplierId.slice(-6)})`
}

export function isDropshipPoint(location: { metadata?: any } | null | undefined): boolean {
  return !!(location?.metadata as any)?.[DROPSHIP_POINT_KEY]
}

/**
 * The profile already made for this supplier, if any. A supplier has up to
 * two: one for goods (courier) and, since #3004, one for samples (letter post
 * abroad, see `lib/dropship-sample-post`). They are never mixed up: a flat
 * letter rate must not be offered on a roll of fabric.
 */
export function pickDropshipProfile(profiles: any[], supplierId: string, kind: "goods" | "samples" = "goods"): any | null {
  return (
    (profiles || []).find(
      (p) =>
        p?.type === DROPSHIP_PROFILE_TYPE &&
        (p?.metadata as any)?.supplier_partner_id === supplierId &&
        ((p?.metadata as any)?.samples === true) === (kind === "samples")
    ) ?? null
  )
}

/** The drop-ship point already made for this supplier, if any (oldest first, deterministic). */
export function pickDropshipPoint(locations: any[], supplierId: string): any | null {
  return (
    [...(locations || [])]
      .filter((l) => (l?.metadata as any)?.[DROPSHIP_POINT_KEY] === supplierId)
      .sort((a, b) => String(a.created_at ?? a.id).localeCompare(String(b.created_at ?? b.id)))[0] ?? null
  )
}

export function readDropshipState(metadata: any): DropshipState | null {
  const d = (metadata as any)?.dropship
  return d && typeof d === "object" && d.location_id && d.supplier_partner_id ? (d as DropshipState) : null
}

/**
 * Where an order's label is booked from (the partner label route).
 *
 * - An existing fulfilment decides it: it already holds the stock move, and
 *   the label must match where the goods actually are.
 * - Every line drop-shipped from ONE point → that point.
 * - No drop-ship line → the partner's own warehouse.
 * - A mix → refuse: one label cannot come from two places. Each part is
 *   fulfilled on its own from the order page.
 */
export function chooseOrderShipFrom(args: {
  own_location_id: string | null
  existing_fulfillment_location_id: string | null
  line_points: Array<string | null>
}):
  | { location_id: string; source: "fulfillment" | "dropship" | "own" }
  | { error: string } {
  if (args.existing_fulfillment_location_id) {
    return { location_id: args.existing_fulfillment_location_id, source: "fulfillment" }
  }
  const points = new Set(args.line_points.map((p) => p ?? "own"))
  if (points.size > 1) {
    return {
      error:
        "This order ships from more than one place (your warehouse and a supplier's, or two suppliers). Fulfil each part from the order page, choosing where it ships from, then book each label.",
    }
  }
  const only = [...points][0]
  if (only && only !== "own") return { location_id: only, source: "dropship" }
  if (!args.own_location_id) {
    return {
      error:
        "No stock location is linked to your sales channel to ship from. Add a location (with phone + pincode) to your store before generating a label.",
    }
  }
  return { location_id: args.own_location_id, source: "own" }
}

// ── container ───────────────────────────────────────────────────────────────

type Ctx = { container: any; producer_partner_id: string; product_id: string }

async function producerChannelId(container: any, partnerId: string): Promise<string> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "partners",
    fields: ["id", "stores.default_sales_channel_id"],
    filters: { id: partnerId },
  })
  const scId = (data?.[0]?.stores || [])[0]?.default_sales_channel_id
  if (!scId) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Your store has no sales channel yet, so nothing can be sold from it.")
  }
  return scId
}

async function readProduct(container: any, productId: string) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: [
      "id",
      "metadata",
      "shipping_profile.id",
      "type.value",
      "sales_channels.id",
      "variants.id",
      "variants.inventory_items.inventory_item_id",
    ],
    filters: { id: productId },
  })
  const product = data?.[0]
  if (!product) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Product ${productId} not found`)
  return product
}

/**
 * The products on these shipping profiles.
 *
 * 🔴 `shipping_profile` → `products` does NOT resolve through the graph: it
 * returns every profile with no products and no error (seen 2026-12-22).
 * `disableDropship` asked it "does another product of this store still ship
 * from this maker?", always heard no, and unlinked the maker's point from the
 * store on the first product switched off — leaving the store's other
 * drop-shipped products with no shipping option at checkout. The link table
 * is the working direction.
 */
export async function productsOnProfiles(container: any, profileIds: string[], fields: string[]): Promise<any[]> {
  if (!profileIds.length) return []
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: links } = await query.graph({
    entity: "product_shipping_profile",
    fields: ["product_id", "shipping_profile_id"],
    filters: { shipping_profile_id: profileIds },
  })
  const profileOf = new Map<string, string>(
    (links || []).filter((l: any) => l?.product_id).map((l: any) => [l.product_id, l.shipping_profile_id])
  )
  if (!profileOf.size) return []
  const { data: products } = await query.graph({
    entity: "product",
    fields: Array.from(new Set(["id", ...fields])),
    filters: { id: Array.from(profileOf.keys()) },
  })
  return (products || []).map((p: any) => ({ ...p, shipping_profile_id: profileOf.get(p.id) ?? null }))
}

export async function ensureProfile(
  container: any,
  supplier: { id: string; name: string },
  kind: "goods" | "samples" = "goods"
): Promise<string> {
  const fulfillment: any = container.resolve(Modules.FULFILLMENT)
  const profiles = await fulfillment.listShippingProfiles({ type: DROPSHIP_PROFILE_TYPE })
  const existing = pickDropshipProfile(profiles, supplier.id, kind)
  if (existing) return existing.id
  const created = await fulfillment.createShippingProfiles({
    name:
      kind === "samples"
        ? dropshipSampleProfileName(supplier.name, supplier.id)
        : dropshipProfileName(supplier.name, supplier.id),
    type: DROPSHIP_PROFILE_TYPE,
    metadata: { supplier_partner_id: supplier.id, ...(kind === "samples" ? { samples: true } : {}) },
  })
  return (Array.isArray(created) ? created[0] : created).id
}

/** The supplier's drop-ship point, created at their warehouse address the first time. */
async function ensurePoint(container: any, supplier: { id: string; name: string }) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const stockLocations: any = container.resolve(Modules.STOCK_LOCATION)

  const home = await resolvePartnerHomeLocationById(container, supplier.id)
  if (!home.location_id) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${supplier.name} has no warehouse address yet, so there is nowhere for the courier to collect from.`
    )
  }
  const { data: homes } = await query.graph({
    entity: "stock_location",
    fields: ["id", "name", "metadata", "address.*"],
    filters: { id: home.location_id },
  })
  const warehouse = homes?.[0]
  const addr = warehouse?.address || {}
  if (!addr.postal_code || !addr.phone || !addr.address_1 || !addr.city) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${supplier.name}'s warehouse needs an address line, city, pincode and phone before a courier can collect from it.`
    )
  }

  const all = await stockLocations.listStockLocations({}, { select: ["id", "metadata", "created_at"] })
  let point = pickDropshipPoint(all, supplier.id)
  if (!point) {
    point = await stockLocations.createStockLocations({
      name: `${supplier.name} · drop-ship`,
      address: {
        address_1: addr.address_1,
        address_2: addr.address_2 ?? null,
        city: addr.city,
        province: addr.province ?? null,
        postal_code: addr.postal_code,
        country_code: addr.country_code,
        phone: addr.phone,
      },
      metadata: { [DROPSHIP_POINT_KEY]: supplier.id, supplier_warehouse_id: warehouse.id },
    })
  }
  return { point, warehouse, country_code: String(addr.country_code || "in").toLowerCase() }
}

/**
 * The point's own fulfilment set, zone and one "Courier cost" option for the
 * supplier's profile. Idempotent: everything is found before it is made.
 */
async function ensureOption(container: any, pointId: string, countryCode: string, profileId: string) {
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
      "fulfillment_sets.service_zones.shipping_options.provider_id",
      "fulfillment_sets.service_zones.shipping_options.shipping_profile_id",
    ],
    filters: { id: pointId },
  })
  const loc = data?.[0] || {}

  if (!(loc.fulfillment_providers || []).some((p: any) => p?.id === DROPSHIP_PROVIDER)) {
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: pointId },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: DROPSHIP_PROVIDER },
    })
  }

  let set = (loc.fulfillment_sets || []).find((s: any) => s?.type === "shipping")
  if (!set) {
    const suffix = pointId.slice(-8)
    set = await fulfillment.createFulfillmentSets({
      name: `Drop-ship (${suffix})`,
      type: "shipping",
      service_zones: [{ name: `Drop-ship zone (${suffix})`, geo_zones: [{ country_code: countryCode, type: "country" }] }],
    })
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: pointId },
      [Modules.FULFILLMENT]: { fulfillment_set_id: set.id },
    })
    const sets = await fulfillment.listFulfillmentSets({ id: set.id }, { relations: ["service_zones"] })
    set = sets?.[0] ?? set
  }
  // The home zone, by name: a point that posts samples has a letter zone too.
  const zone: any = pickHomeZone(set.service_zones)
  if (!zone?.id) throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `Drop-ship point ${pointId} has no service zone`)

  // The courier option specifically: the internal manual option of another
  // profile must not count as "this profile is already served".
  const has = (zone.shipping_options || []).some(
    (o: any) => o?.shipping_profile_id === profileId && (o?.provider_id ?? DROPSHIP_PROVIDER) === DROPSHIP_PROVIDER
  )
  if (!has) {
    await createShippingOptionsWorkflow(container).run({
      input: [
        {
          name: "Courier cost",
          service_zone_id: zone.id,
          shipping_profile_id: profileId,
          provider_id: DROPSHIP_PROVIDER,
          price_type: "calculated",
          data: {},
          type: {
            label: "Courier",
            description: "Shipped by the maker straight to you, live courier rate",
            code: `dropship-${pointId.slice(-8)}`,
          },
          rules: [
            { attribute: "enabled_in_store", value: "true", operator: "eq" },
            { attribute: "is_return", value: "false", operator: "eq" },
          ],
        },
      ] as any,
    })
  }
  await ensureDropshipManualOption(container, pointId)
}

/** Internal manual option a drop-ship point uses to record a fulfilment (never offered at checkout). */
export const DROPSHIP_MANUAL_OPTION_CODE_PREFIX = "dropship-manual-"
const MANUAL_PROVIDER = "manual_manual"

/**
 * #2732 Flow B — a label is booked on a PLAIN fulfilment made with a manual
 * option (so no carrier is called twice), and Medusa refuses a fulfilment
 * whose option's shipping profile is not the order line's. A drop-ship
 * product sits on the supplier's drop-ship profile, which had only the
 * courier option — so every drop-ship label failed with "Shipping profile …
 * does not match". This gives each profile served at the point a manual
 * option there, hidden from the store (`enabled_in_store = false`).
 *
 * Idempotent, and called again by the label route, so points made before this
 * existed are repaired the first time their supplier books a label.
 */
export async function ensureDropshipManualOption(container: any, pointId: string): Promise<void> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const { data } = await query.graph({
    entity: "stock_location",
    fields: [
      "id",
      "fulfillment_providers.id",
      "fulfillment_sets.type",
      "fulfillment_sets.service_zones.id",
      "fulfillment_sets.service_zones.name",
      "fulfillment_sets.service_zones.shipping_options.provider_id",
      "fulfillment_sets.service_zones.shipping_options.shipping_profile_id",
    ],
    filters: { id: pointId },
  })
  const loc = data?.[0]
  const zone: any = pickHomeZone((loc?.fulfillment_sets || []).find((s: any) => s?.type === "shipping")?.service_zones)
  if (!zone?.id) return
  const opts: any[] = zone.shipping_options || []
  const profiles = Array.from(
    new Set(opts.filter((o) => o?.provider_id === DROPSHIP_PROVIDER).map((o) => o.shipping_profile_id).filter(Boolean))
  ) as string[]
  const missing = profiles.filter(
    (p) => !opts.some((o) => o?.provider_id === MANUAL_PROVIDER && o.shipping_profile_id === p)
  )
  if (!missing.length) return

  if (!(loc.fulfillment_providers || []).some((p: any) => p?.id === MANUAL_PROVIDER)) {
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: pointId },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: MANUAL_PROVIDER },
    })
  }
  await createShippingOptionsWorkflow(container).run({
    input: missing.map((profileId) => ({
      name: "Drop-ship fulfilment (internal)",
      service_zone_id: zone.id,
      shipping_profile_id: profileId,
      provider_id: MANUAL_PROVIDER,
      price_type: "flat",
      prices: [{ amount: 0, currency_code: "inr" }],
      data: {},
      type: {
        label: "Drop-ship fulfilment",
        description: "Internal: records a drop-ship fulfilment. Not offered at checkout.",
        code: `${DROPSHIP_MANUAL_OPTION_CODE_PREFIX}${pointId.slice(-8)}`,
      },
      rules: [
        { attribute: "enabled_in_store", value: "false", operator: "eq" },
        { attribute: "is_return", value: "false", operator: "eq" },
      ],
    })) as any,
  })
}

/**
 * Give the point a stock level for each inventory item, so the order can be
 * fulfilled there. A supplier's count is what they CAN supply, not stock on a
 * shelf (founder, 2026-12-03), so the point takes the highest count already
 * listed for the item and never touches the existing levels.
 */
export async function ensureLevels(container: any, pointId: string, inventoryItemIds: string[]) {
  if (!inventoryItemIds.length) return
  const inventory: any = container.resolve(Modules.INVENTORY)
  const levels = await inventory.listInventoryLevels({ inventory_item_id: inventoryItemIds })
  const toCreate = inventoryItemIds
    .filter((id) => !levels.some((l: any) => l.inventory_item_id === id && l.location_id === pointId))
    .map((id) => ({
      inventory_item_id: id,
      location_id: pointId,
      stocked_quantity: Math.max(
        0,
        ...levels.filter((l: any) => l.inventory_item_id === id).map((l: any) => Number(l.stocked_quantity) || 0)
      ),
    }))
  if (toCreate.length) await inventory.createInventoryLevels(toCreate)
}

export async function enableDropship(
  ctx: Ctx & { supplier_partner_id: string; supplier_pay?: unknown }
): Promise<{
  dropship: DropshipState
  pickup: { registered: boolean; name: string | null; error: string | null }
  /** #3004 — set for a sample: whether buyers abroad get a letter-post option. Null for goods. */
  sample_post: SamplePostResult | null
}> {
  const { container, producer_partner_id, product_id, supplier_partner_id } = ctx
  // Validated before anything is created, so a bad cut changes nothing.
  const requestedPay = ctx.supplier_pay === undefined ? undefined : normalizeSupplierPayRule(ctx.supplier_pay)
  if (supplier_partner_id === producer_partner_id) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "You can't drop-ship from your own store.")
  }
  if (!(await partnerHasPlanFeature(container, producer_partner_id, PLAN_FEATURE_PRODUCER))) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Selling a maker's work shipped from their workshop is part of the producer plan. Upgrade to Growth to use it."
    )
  }
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: suppliers } = await query.graph({
    entity: "partners",
    fields: ["id", "name", "status", "dropship_listed"],
    filters: { id: supplier_partner_id },
  })
  const supplier = suppliers?.[0]
  if (!supplier || supplier.status !== "active") {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "That supplier is not an active partner.")
  }

  const channelId = await producerChannelId(container, producer_partner_id)
  const product = await readProduct(container, product_id)
  // A maker who hid themselves from sellers takes no NEW products; one already
  // shipping this product keeps it (changing the pay re-saves the same maker).
  if (
    supplier.dropship_listed === false &&
    readDropshipState(product.metadata)?.supplier_partner_id !== supplier.id
  ) {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `${supplier.name} isn't taking drop-ship orders from sellers right now.`
    )
  }
  if (!(product.sales_channels || []).some((c: any) => c?.id === channelId)) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "This product is not listed in your store.")
  }

  // #3004 — a sample goes onto the maker's SAMPLES profile, which also carries
  // a letter-post option for buyers abroad, copied from the seller's own.
  const isSample = isSampleProductType(product.type?.value)
  const profileId = await ensureProfile(container, supplier, isSample ? "samples" : "goods")
  const { point, warehouse, country_code } = await ensurePoint(container, supplier)
  await ensureOption(container, point.id, country_code, profileId)
  await linkSalesChannelsToStockLocationWorkflow(container).run({
    input: { id: point.id, add: [channelId], remove: [] },
  })
  const earlier = readDropshipState(product.metadata)
  // The profile the product was on in the seller's own store: where their
  // letter option lives. A product already drop-shipped remembers it.
  const ownProfileId =
    earlier?.previous_shipping_profile_id ??
    (product.shipping_profile?.id &&
    product.shipping_profile.id !== profileId &&
    product.shipping_profile.id !== earlier?.shipping_profile_id
      ? product.shipping_profile.id
      : null)
  let sample_post: SamplePostResult | null = null
  if (isSample) {
    try {
      sample_post = await ensureSamplePostOption(container, {
        point_id: point.id,
        sample_profile_id: profileId,
        seller_channel_id: channelId,
        previous_profile_id: ownProfileId,
        home_country: country_code,
      })
    } catch (e: any) {
      // Not fatal: the sample still sells in the maker's country by courier.
      sample_post = {
        status: "none",
        reason: `The letter-post option could not be added: ${String(e?.message ?? e)}`,
        option_name: null,
        countries: 0,
      }
    }
  }
  const itemIds = (product.variants || []).flatMap((v: any) =>
    (v.inventory_items || []).map((i: any) => i.inventory_item_id).filter(Boolean)
  )
  await ensureLevels(container, point.id, Array.from(new Set(itemIds)))

  // The courier collects from the supplier's address. Register it once on
  // their own warehouse and share the name, so both point at one registration.
  const pickup = { registered: false, name: null as string | null, error: null as string | null }
  try {
    const name =
      (point.metadata as any)?.[DELHIVERY_WAREHOUSE_METADATA_KEY] ||
      (await ensureCarrierPickup(container, "delhivery", warehouse.id, { metadata: warehouse.metadata }))
    if (!(point.metadata as any)?.[DELHIVERY_WAREHOUSE_METADATA_KEY]) {
      const stockLocations: any = container.resolve(Modules.STOCK_LOCATION)
      await stockLocations.updateStockLocations(point.id, {
        metadata: { ...(point.metadata || {}), [DELHIVERY_WAREHOUSE_METADATA_KEY]: name },
      })
    }
    pickup.registered = true
    pickup.name = name
  } catch (e: any) {
    // Not fatal: checkout and the fulfilment work; only the label needs it,
    // and the label step registers on its own when it can.
    pickup.error = String(e?.message ?? e)
  }

  const previous = earlier
  const state: DropshipState = {
    supplier_partner_id: supplier.id,
    supplier_name: supplier.name,
    location_id: point.id,
    shipping_profile_id: profileId,
    previous_shipping_profile_id: ownProfileId,
    enabled_at: previous?.enabled_at ?? new Date().toISOString(),
    // Kept when the seller re-saves without stating it; the default otherwise.
    supplier_pay: requestedPay ?? previous?.supplier_pay ?? DEFAULT_SUPPLIER_PAY,
  }
  await updateProductsWorkflow(container).run({
    input: {
      selector: { id: product_id },
      update: { shipping_profile_id: profileId, metadata: { ...(product.metadata || {}), dropship: state } },
    } as any,
  })
  return { dropship: state, pickup, sample_post }
}

export async function disableDropship(ctx: Ctx): Promise<{ restored_shipping_profile_id: string | null }> {
  const { container, producer_partner_id, product_id } = ctx
  const product = await readProduct(container, product_id)
  const state = readDropshipState(product.metadata)
  if (!state) return { restored_shipping_profile_id: product.shipping_profile?.id ?? null }

  const { dropship: _drop, ...rest } = (product.metadata || {}) as any
  await updateProductsWorkflow(container).run({
    input: {
      selector: { id: product_id },
      update: {
        ...(state.previous_shipping_profile_id ? { shipping_profile_id: state.previous_shipping_profile_id } : {}),
        // `null` clears the key: the product module MERGES metadata, so a key
        // left out would survive.
        metadata: { ...rest, dropship: null },
      },
    } as any,
  })

  // Unlink the point from this store only when no other product of the store
  // still ships from this supplier.
  const channelId = await producerChannelId(container, producer_partner_id)
  // Both of the supplier's profiles (goods and samples, #3004) ship from the
  // one point, so a product on either keeps the link.
  const fulfillment: any = container.resolve(Modules.FULFILLMENT)
  const profiles = await fulfillment.listShippingProfiles({ type: DROPSHIP_PROFILE_TYPE })
  const profileIds = (profiles || [])
    .filter(
      (sp: any) =>
        sp?.id === state.shipping_profile_id || (sp?.metadata as any)?.supplier_partner_id === state.supplier_partner_id
    )
    .map((sp: any) => sp.id)
  const others = await productsOnProfiles(container, profileIds, ["id", "sales_channels.id"])
  const stillUsed = others.some(
    (p: any) => p?.id !== product_id && (p.sales_channels || []).some((c: any) => c?.id === channelId)
  )
  if (!stillUsed) {
    await linkSalesChannelsToStockLocationWorkflow(container).run({
      input: { id: state.location_id, add: [], remove: [channelId] },
    })
  }
  return { restored_shipping_profile_id: state.previous_shipping_profile_id }
}
