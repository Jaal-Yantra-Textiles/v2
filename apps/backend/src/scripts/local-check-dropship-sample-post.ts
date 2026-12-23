/**
 * LOCAL ONLY — proves #3004 on the local database: a SAMPLE switched to
 * "ships from the maker" gets a letter-post option for buyers abroad.
 *
 *   DATABASE_URL=postgres://postgres@localhost:5432/medusa-jyt npx medusa exec ./src/scripts/local-check-dropship-sample-post.ts
 *
 * Uses the local test seller "House Test", its test product and the local
 * test supplier. Made-up data only.
 */
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createShippingOptionsWorkflow, updateProductVariantsWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"

import { disableDropship, enableDropship } from "../lib/dropship"

const SELLER = "01M8TJC355JD7NMKZRJG54KBMS"
const SUPPLIER = "01M8WMPYC5P4ZRWNZ6TVHF1J7V"
const PRODUCT = "prod_01M8XV1MQJWDBS4TMB0Y7XFGH9"
const VARIANT = "variant_01M8XV1N035TCX6K9Z1PWYYA4X"
const SELLER_LOCATION = "sloc_01M8TJGAKSFFWMSQVCT9R9AC1V"

export default async function localCheckDropshipSamplePost({ container }: { container: any }) {
  if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || "")) {
    throw new Error("local only: DATABASE_URL must point at localhost")
  }
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const fulfillment: any = container.resolve(Modules.FULFILLMENT)
  const products: any = container.resolve(Modules.PRODUCT)

  // Start clean: off, so the product is on the seller's own profile.
  await disableDropship({ container, producer_partner_id: SELLER, product_id: PRODUCT })

  let [type] = await products.listProductTypes({ value: "Sample" })
  if (!type) type = await products.createProductTypes({ value: "Sample" })

  let [own] = await fulfillment.listShippingProfiles({ name: "Samples by post · local check" })
  if (!own) own = await fulfillment.createShippingProfiles({ name: "Samples by post · local check", type: "custom" })

  const { data: locs } = await query.graph({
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
    filters: { id: SELLER_LOCATION },
  })
  const loc = locs[0]
  if (!(loc.fulfillment_providers || []).some((p: any) => p.id === "manual_manual")) {
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: SELLER_LOCATION },
      [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
    })
  }
  let set = (loc.fulfillment_sets || []).find((s: any) => s.type === "shipping")
  if (!set) {
    set = await fulfillment.createFulfillmentSets({ name: "House Test shipping (local check)", type: "shipping" })
    await link.create({
      [Modules.STOCK_LOCATION]: { stock_location_id: SELLER_LOCATION },
      [Modules.FULFILLMENT]: { fulfillment_set_id: set.id },
    })
  }
  let zone = (set.service_zones || []).find((z: any) => z.name === "International · local check")
  if (!zone) {
    zone = await fulfillment.createServiceZones({
      name: "International · local check",
      fulfillment_set_id: set.id,
      geo_zones: ["de", "fr", "in"].map((country_code) => ({ type: "country", country_code })),
    })
    zone = Array.isArray(zone) ? zone[0] : zone
  }
  if (!(zone.shipping_options || []).some((o: any) => o.shipping_profile_id === own.id)) {
    await createShippingOptionsWorkflow(container).run({
      input: [
        {
          name: "Sample post (letter)",
          service_zone_id: zone.id,
          shipping_profile_id: own.id,
          provider_id: "manual_manual",
          price_type: "flat",
          prices: [
            { amount: 7, currency_code: "eur" },
            { amount: 700, currency_code: "inr" },
          ],
          data: {},
          type: { label: "Sample post", description: "Small fabric samples sent by letter post", code: "sample-post-local" },
          rules: [
            { attribute: "enabled_in_store", value: "true", operator: "eq" },
            { attribute: "is_return", value: "false", operator: "eq" },
          ],
        },
      ] as any,
    })
  }

  await updateProductsWorkflow(container).run({
    input: { selector: { id: PRODUCT }, update: { type_id: type.id, shipping_profile_id: own.id } } as any,
  })
  await updateProductVariantsWorkflow(container).run({
    input: {
      selector: { id: VARIANT },
      update: {
        prices: [
          { amount: 11000, currency_code: "inr" },
          { amount: 30, currency_code: "eur" },
        ],
      },
    } as any,
  })

  const first = await enableDropship({ container, producer_partner_id: SELLER, product_id: PRODUCT, supplier_partner_id: SUPPLIER })
  const second = await enableDropship({ container, producer_partner_id: SELLER, product_id: PRODUCT, supplier_partner_id: SUPPLIER })

  const { data: points } = await query.graph({
    entity: "stock_location",
    fields: [
      "id",
      "fulfillment_sets.service_zones.name",
      "fulfillment_sets.service_zones.geo_zones.country_code",
      "fulfillment_sets.service_zones.shipping_options.id",
      "fulfillment_sets.service_zones.shipping_options.name",
      "fulfillment_sets.service_zones.shipping_options.provider_id",
      "fulfillment_sets.service_zones.shipping_options.shipping_profile.name",
    ],
    filters: { id: first.dropship.location_id },
  })
  const zones = (points[0].fulfillment_sets || []).flatMap((s: any) => s.service_zones || [])
  console.log(
    "RESULT " +
      JSON.stringify(
        {
          first: first.sample_post,
          second: second.sample_post,
          state: first.dropship,
          previous_kept: second.dropship.previous_shipping_profile_id === own.id,
          zones: zones.map((z: any) => ({
            name: z.name,
            countries: (z.geo_zones || []).map((g: any) => g.country_code).sort(),
            options: (z.shipping_options || []).map((o: any) => `${o.name} | ${o.provider_id} | ${o.shipping_profile?.name}`),
          })),
        },
        null,
        1
      )
  )
}
