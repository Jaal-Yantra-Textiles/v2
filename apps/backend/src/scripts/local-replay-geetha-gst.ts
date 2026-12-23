// LOCAL ONLY, NOT COMMITTED — replays prod order #182 (Geetha) through the
// real cart → order flow so its tax numbers can be read in the local admin.
import { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import {
  addShippingMethodToCartWorkflow,
  completeCartWorkflow,
  createCartWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
  createProductsWorkflow,
  createPromotionsWorkflow,
  createShippingOptionsWorkflow,
  listShippingOptionsForCartWorkflow,
} from "@medusajs/medusa/core-flows"

const REGION = "reg_01KPSE6ZRA7YGX27ZSDR86528K" // India, tax-inclusive
const CHANNEL = "sc_01KPSE6ZQATAQ8JQBDBHJ6573A" // ships to IN locally
const ZONE = "serzo_01KPSE6ZWB33W6HTAP6JPPEJT9"
const PROFILE = "sp_01KP5STH87WG33DA3HZ8YTTAX9"

export default async function replay({ container }: ExecArgs) {
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const tax: any = container.resolve(Modules.TAX)

  if (process.env.DATABASE_URL?.includes("localhost") !== true) {
    throw new Error("local DB only")
  }

  // The local "Hello" 10% default rate is test junk prod does not have.
  const hello = await tax.listTaxRates({ name: "Hello", is_default: true })
  if (hello.length) for (const r of hello) await tax.updateTaxRates(r.id, { is_default: false })

  const { data: types } = await query.graph({
    entity: "product_type",
    fields: ["id"],
    filters: { value: "jyt_tax_in_textile_over_2500" },
  })
  if (!types[0]) throw new Error("run seed-in-textile-tax-class first")

  const stamp = Date.now()
  const { result: [product] } = await createProductsWorkflow(container).run({
    input: {
      products: [{
        title: `Replay Kantha Quilt ${stamp}`,
        status: "published",
        type_id: types[0].id,
        shipping_profile_id: PROFILE,
        sales_channels: [{ id: CHANNEL }],
        options: [{ title: "Size", values: ["Queen"] }],
        variants: [{
          title: "Queen",
          options: { Size: "Queen" },
          manage_inventory: false,
          prices: [{ currency_code: "inr", amount: 11000 }],
        }],
      }],
    },
  })

  const code = `GEETHA-REPLAY-${stamp}`
  await createPromotionsWorkflow(container).run({
    input: {
      promotionsData: [{
        code,
        type: "standard",
        status: "active",
        is_automatic: false,
        is_tax_inclusive: true,
        application_method: {
          type: "fixed",
          target_type: "items",
          allocation: "each",
          value: 4800,
          max_quantity: 1,
          currency_code: "inr",
          target_rules: [{ attribute: "items.product.id", operator: "in", values: [product.id] }],
        },
      }],
    } as any,
  })

  const { result: cart } = await createCartWorkflow(container).run({
    input: {
      region_id: REGION,
      sales_channel_id: CHANNEL,
      currency_code: "inr",
      email: "replay-geetha@example.com",
      shipping_address: {
        first_name: "Replay", last_name: "Geetha", address_1: "Old Madras Road",
        city: "Bangalore", postal_code: "560049", country_code: "in",
      },
      items: [{ variant_id: product.variants[0].id, quantity: 1 }],
      promo_codes: [code],
    },
  })
  const { result: valid } = await listShippingOptionsForCartWorkflow(container).run({
    input: { cart_id: cart.id, is_return: false },
  })
  log.info(`VALID_OPTIONS ${JSON.stringify((valid as any[]).map((o) => [o.id, o.name, o.service_zone_id]))}`)
  const zone = (valid as any[])[0]?.service_zone_id ?? ZONE
  const { result: [option] } = await createShippingOptionsWorkflow(container).run({
    input: [{
      name: `Replay courier ${stamp}`,
      service_zone_id: zone,
      shipping_profile_id: PROFILE,
      provider_id: "manual_manual",
      price_type: "flat",
      type: { label: "Courier", description: "replay", code: `replay-${stamp}` },
      prices: [{ currency_code: "inr", amount: 374.44 }],
      rules: [
        { attribute: "enabled_in_store", operator: "eq", value: "true" },
        { attribute: "is_return", operator: "eq", value: "false" },
      ],
    }],
  })

  await addShippingMethodToCartWorkflow(container).run({
    input: { cart_id: cart.id, options: [{ id: option.id }] },
  })
  const { result: pc } = await createPaymentCollectionForCartWorkflow(container).run({
    input: { cart_id: cart.id },
  })
  await createPaymentSessionsWorkflow(container).run({
    input: { payment_collection_id: (pc as any).id ?? (pc as any)[0]?.id, provider_id: "pp_system_default", data: { external_payment: { source: "payu_link", replay: true } } },
  })
  const { result: done } = await completeCartWorkflow(container).run({ input: { id: cart.id } })

  const { data: [order] } = await query.graph({
    entity: "order",
    fields: [
      "id", "display_id", "total", "subtotal", "tax_total", "original_tax_total",
      "original_total", "discount_total", "discount_subtotal", "discount_tax_total",
      "item_subtotal", "shipping_subtotal",
      "items.tax_lines.*", "items.adjustments.*", "shipping_methods.tax_lines.*",
    ],
    filters: { id: (done as any).id },
  })
  log.info(`REPLAY_ORDER ${JSON.stringify(order, null, 1)}`)
}
