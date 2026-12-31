import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createShippingOptionsWorkflow } from "@medusajs/medusa/core-flows"
import * as fs from "fs"
import {
  SELLER_TERMS_VERSION,
  SUPPLY_TERMS_VERSION,
  termsAcceptance,
  withTermsAccepted,
  withTermsAcceptedFor,
} from "../../apps/backend/src/lib/seller-terms"
import * as path from "path"

/**
 * Fixture for `partner-fulfillment-courier-parcel.spec.ts` (Neelkala order #5026,
 * 2026-12-13): a partner whose OWN warehouse (PIN 742304) offers
 *   - "Standard Shipping"  → Delhivery, booked on our account
 *   - "Domestic Shipping · E2E" → manual (the partner books the courier)
 *   - "Return Shipping"    → Delhivery return (must not be offered)
 * and an order whose product has NO weight and whose buyer has NO phone.
 *
 * Run: pnpm --filter @jyt/backend exec medusa exec ../../e2e/helpers/e2e-seed-courier-parcel.ts
 * Writes apps/backend/.e2e-courier-seed.json for the spec.
 *
 * 🔴 The server under test MUST run with DELHIVERY_STUB=1: Delhivery has no
 * sandbox, and a live create is a billable waybill.
 */
const SEED_FILE = path.resolve(__dirname, "../../apps/backend/.e2e-courier-seed.json")
const PASSWORD = "supersecret"

export default async function seedCourierParcel({ container }: ExecArgs) {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const link: any = container.resolve(ContainerRegistrationKeys.LINK)
  const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
  const stamp = Date.now()

  const { data: regions } = await query.graph({ entity: "region", fields: ["id", "currency_code", "countries.iso_2"] })
  const region = (regions || []).find((r: any) => (r.countries || []).some((c: any) => c.iso_2 === "in"))
  if (!region) throw new Error("E2E courier seed: no region with India in it.")
  const { data: profiles } = await query.graph({ entity: "shipping_profile", fields: ["id", "type"] })
  const profile = (profiles || []).find((p: any) => p.type === "default") ?? profiles?.[0]
  if (!profile) throw new Error("E2E courier seed: no shipping profile.")

  // ── Partner who can log in (active, verified, email verified) ──
  const partnerModule: any = container.resolve("partner")
  const authModule: any = container.resolve(Modules.AUTH)
  const email = `e2e-courier-${stamp}@jyt.test`
  const partner = await partnerModule.createPartners({
    name: "E2E Basu Swatch Studio",
    handle: `e2e-courier-${stamp}`,
    status: "active",
    is_verified: true,
  })
  // Seller + supply terms accepted, else a modal covers every page.
  await partnerModule.updatePartners({
    id: partner.id,
    metadata: withTermsAcceptedFor(
      "supply",
      withTermsAccepted(partner.metadata, termsAcceptance(SELLER_TERMS_VERSION, { "user-agent": "e2e-seed" }, null)),
      termsAcceptance(SUPPLY_TERMS_VERSION, { "user-agent": "e2e-seed" }, null)
    ),
  })
  await partnerModule.createPartnerAdmins({ email, first_name: "Arun", last_name: "E2E", role: "admin", partner_id: partner.id })
  // Through the emailpass provider itself, so the hash is whatever it verifies.
  const reg: any = await authModule.register("emailpass", { body: { email, password: PASSWORD } } as any)
  if (!reg?.success) throw new Error(`E2E courier seed: register failed: ${reg?.error}`)
  const identity: any = await authModule.updateAuthIdentities({ id: reg.authIdentity.id, app_metadata: { partner_id: partner.id } })
  const now = new Date()
  await authModule.createAuthVerifications([
    { auth_identity_id: identity.id, entity_id: email, entity_type: "email", code_provider: "emailpass", requested_at: now, verified_at: now },
  ])

  // ── Its warehouse, sales channel and store ──
  const locationModule: any = container.resolve(Modules.STOCK_LOCATION)
  const location = await locationModule.createStockLocations({
    name: `E2E Swatch Warehouse ${stamp}`,
    address: {
      address_1: "Station Road",
      city: "Bishnupur",
      postal_code: "742304",
      country_code: "in",
      phone: "9000000106",
    },
  })
  const salesChannelModule: any = container.resolve(Modules.SALES_CHANNEL)
  const channel = await salesChannelModule.createSalesChannels({ name: `E2E Courier Channel ${stamp}` })
  await link.create({ [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id }, [Modules.STOCK_LOCATION]: { stock_location_id: location.id } })
  for (const provider of ["delhivery_delhivery", "manual_manual"]) {
    await link.create({ [Modules.STOCK_LOCATION]: { stock_location_id: location.id }, [Modules.FULFILLMENT]: { fulfillment_provider_id: provider } })
  }

  const storeModule: any = container.resolve(Modules.STORE)
  const store = await storeModule.createStores({
    name: `E2E Courier Store ${stamp}`,
    default_sales_channel_id: channel.id,
    default_location_id: location.id,
    default_region_id: region.id,
    supported_currencies: [{ currency_code: "inr", is_default: true }],
  })
  await link.create({ partner: { partner_id: partner.id }, store: { store_id: store.id } })

  // ── Shipping: one zone (India), three options like Neelkala's ──
  const fulfillmentModule: any = container.resolve(Modules.FULFILLMENT)
  const fset = await fulfillmentModule.createFulfillmentSets({
    name: `E2E Courier Shipping ${stamp}`,
    type: "shipping",
    service_zones: [{ name: `India ${stamp}`, geo_zones: [{ type: "country", country_code: "in" }] }],
  })
  await link.create({ [Modules.STOCK_LOCATION]: { stock_location_id: location.id }, [Modules.FULFILLMENT]: { fulfillment_set_id: fset.id } })
  const zoneId = fset.service_zones[0].id

  const option = (name: string, provider_id: string, isReturn: boolean, amount: number) => ({
    name,
    service_zone_id: zoneId,
    shipping_profile_id: profile.id,
    provider_id,
    price_type: "flat" as const,
    type: { label: name, description: name, code: name.toLowerCase().replace(/[^a-z]+/g, "-") },
    prices: [{ currency_code: "inr", amount }],
    rules: [
      { attribute: "enabled_in_store", value: "true", operator: "eq" as const },
      { attribute: "is_return", value: isReturn ? "true" : "false", operator: "eq" as const },
    ],
  })
  const { result: options } = await createShippingOptionsWorkflow(container).run({
    input: [
      option("Standard Shipping", "delhivery_delhivery", false, 68.94),
      option("Domestic Shipping · E2E", "manual_manual", false, 99),
      option("Return Shipping", "delhivery_delhivery", true, 0),
    ],
  })
  const standard = options.find((o: any) => o.name === "Standard Shipping")
  const selfShip = options.find((o: any) => o.name.startsWith("Domestic"))

  // ── A swatch set with NO weight (Neelkala's was an estimate) ──
  const productModule: any = container.resolve(Modules.PRODUCT)
  const product = await productModule.createProducts({
    title: `E2E Swatch Set ${stamp}`,
    handle: `e2e-swatch-${stamp}`,
    status: "published",
    options: [{ title: "Size", values: ["One"] }],
    variants: [{ title: "One", sku: `E2E-SWATCH-${stamp}`, manage_inventory: false, options: { Size: "One" } }],
  })
  const variantId = product.variants[0].id
  await link.create({ [Modules.PRODUCT]: { product_id: product.id }, [Modules.FULFILLMENT]: { shipping_profile_id: profile.id } })
  await link.create({ [Modules.PRODUCT]: { product_id: product.id }, [Modules.SALES_CHANNEL]: { sales_channel_id: channel.id } })

  // ── The order: Mumbai buyer, NO phone, buyer chose Standard (Delhivery) ──
  const orderModule: any = container.resolve(Modules.ORDER)
  const order = await orderModule.createOrders({
    status: "pending",
    region_id: region.id,
    currency_code: "inr",
    sales_channel_id: channel.id,
    email: "e2e-buyer@jyt.test",
    shipping_address: {
      first_name: "Meera",
      last_name: "E2E",
      address_1: "Example House, A-101",
      city: "Mumbai",
      postal_code: "400001",
      country_code: "in",
      phone: "",
    },
    items: [
      { title: `E2E Swatch Set ${stamp}`, quantity: 1, unit_price: 500, variant_id: variantId, product_id: product.id, requires_shipping: true },
    ],
    shipping_methods: [{ name: "Standard Shipping", amount: 68.94, shipping_option_id: standard.id }],
    metadata: { source: "e2e-courier-parcel" },
  })
  await link.create({ partner: { partner_id: partner.id }, order: { order_id: order.id } })

  // A second order the buyer chose to self-ship: the partner books any courier
  // and types the tracking number in the next step ("Mark as shipped").
  const selfShipOrder = await orderModule.createOrders({
    status: "pending",
    region_id: region.id,
    currency_code: "inr",
    sales_channel_id: channel.id,
    email: "e2e-buyer-selfship@jyt.test",
    shipping_address: {
      first_name: "Asha",
      last_name: "E2E",
      address_1: "12 Park Street",
      city: "Kolkata",
      postal_code: "700016",
      country_code: "in",
      phone: "+91 98300 00000",
    },
    items: [
      { title: `E2E Swatch Set ${stamp}`, quantity: 1, unit_price: 500, variant_id: variantId, product_id: product.id, requires_shipping: true },
    ],
    shipping_methods: [{ name: selfShip.name, amount: 0, shipping_option_id: selfShip.id }],
    metadata: { source: "e2e-courier-parcel" },
  })
  await link.create({ partner: { partner_id: partner.id }, order: { order_id: selfShipOrder.id } })

  // The partner's fee row the courier cost is charged against ("JYT takes the payment").
  const billing: any = container.resolve("partner_billing")
  await billing.createPartnerFees([
    {
      partner_id: partner.id,
      order_id: order.id,
      order_total: 568.94,
      currency_code: "inr",
      fee_basis: "percentage",
      fee_rate: 1700,
      fee_amount: 96.72,
      status: "accrued",
      accrued_at: now,
      metadata: { source: "e2e-courier-parcel" },
    },
  ])

  const out = {
    partnerEmail: email,
    partnerPassword: PASSWORD,
    partnerId: partner.id,
    orderId: order.id,
    selfShipOrderId: selfShipOrder.id,
    locationId: location.id,
    standardOptionId: standard.id,
    selfShipOptionId: selfShip.id,
  }
  fs.writeFileSync(SEED_FILE, JSON.stringify(out, null, 2))
  logger.info(`E2E courier seed written to ${SEED_FILE}: ${JSON.stringify(out)}`)
}
