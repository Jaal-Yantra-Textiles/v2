// LOCAL ONLY, NOT COMMITTED — #2973 checks the in-gst provider on real carts.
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

export default async function check({ container }: ExecArgs) {
  const log = container.resolve(ContainerRegistrationKeys.LOGGER)
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const tax: any = container.resolve(Modules.TAX)
  const cartModule: any = container.resolve(Modules.CART)
  if (process.env.DATABASE_URL?.includes("localhost") !== true) throw new Error("local DB only")

  const hello = await tax.listTaxRates({ name: "Hello", is_default: true })
  for (const r of hello) await tax.updateTaxRates(r.id, { is_default: false })
  const regions = await tax.listTaxRegions({ country_code: "in", parent_id: null })
  const provider = process.env.GST_PROVIDER ?? "tp_in-gst_in-gst"
  for (const r of regions) await tax.updateTaxRegions({ id: r.id, provider_id: provider })
  log.info(`IN_REGIONS ${JSON.stringify(regions.map((r: any) => r.id))} -> ${provider}`)

  const { data: types } = await query.graph({ entity: "product_type", fields: ["id"], filters: { value: "jyt_tax_in_textile_over_2500" } })
  const stamp = Date.now()
  const mk = (title: string, amount: number, type_id?: string, hs_code?: string) => ({
    title: `${title} ${stamp}`, status: "published" as const, type_id, hs_code,
    shipping_profile_id: PROFILE, sales_channels: [{ id: CHANNEL }],
    options: [{ title: "Size", values: ["One"] }],
    variants: [{ title: "One", options: { Size: "One" }, manage_inventory: false, prices: [{ currency_code: "inr", amount }] }],
  })
  const { result: products } = await createProductsWorkflow(container).run({ input: { products: [
    mk("Quilt tagged 11000", 11000, types[0]?.id),
    mk("Kurta 2600 untagged", 2600),
    mk("Silk metre tagged 860", 860, types[0]?.id, "5007"),
    mk("Shawl 44000 untyped", 44000, undefined, "6214"),
  ] } })
  const code = `GST-CHECK-${stamp}`
  await createPromotionsWorkflow(container).run({ input: { promotionsData: [{
    code, type: "standard", status: "active", is_automatic: false, is_tax_inclusive: true,
    application_method: { type: "fixed", target_type: "items", allocation: "each", value: 4800, max_quantity: 1, currency_code: "inr",
      target_rules: [{ attribute: "items.product.id", operator: "in", values: [products[0].id] }] },
  }] } as any })

  const { result: cart } = await createCartWorkflow(container).run({ input: {
    region_id: REGION, sales_channel_id: CHANNEL, currency_code: "inr", email: "gst-check@example.com",
    shipping_address: { first_name: "G", last_name: "C", address_1: "x", city: "Bangalore", postal_code: "560049", country_code: "in" },
    items: products.map((p: any) => ({ variant_id: p.variants[0].id, quantity: 1 })),
    promo_codes: [code],
  } })
  // A design-order style line: no product, GST-exclusive price.
  await cartModule.addLineItems(cart.id, [{ title: "Design: cream khadi blazer", quantity: 1, unit_price: 6000, is_tax_inclusive: false, is_custom_price: true, requires_shipping: false }])
  const { result: valid } = await listShippingOptionsForCartWorkflow(container).run({ input: { cart_id: cart.id, is_return: false } })
  const zone = (valid as any[])[0]?.service_zone_id ?? ZONE
  const { result: [option] } = await createShippingOptionsWorkflow(container).run({ input: [{
    name: `GST check courier ${stamp}`, service_zone_id: zone, shipping_profile_id: PROFILE, provider_id: "manual_manual", price_type: "flat",
    type: { label: "Courier", description: "check", code: `gstcheck-${stamp}` }, prices: [{ currency_code: "inr", amount: 374.44 }],
    rules: [{ attribute: "enabled_in_store", operator: "eq", value: "true" }, { attribute: "is_return", operator: "eq", value: "false" }],
  }] })
  await addShippingMethodToCartWorkflow(container).run({ input: { cart_id: cart.id, options: [{ id: option.id }] } })
  const { updateTaxLinesWorkflow } = await import("@medusajs/medusa/core-flows")
  await updateTaxLinesWorkflow(container).run({ input: { cart_id: cart.id } })

  const { data: [c] } = await query.graph({ entity: "cart", filters: { id: cart.id }, fields: [
    "id", "total", "tax_total", "items.id", "items.title", "items.unit_price", "items.is_tax_inclusive", "items.adjustments.amount",
    "items.tax_lines.rate", "items.tax_lines.provider_id", "items.tax_total", "shipping_methods.amount", "shipping_methods.tax_lines.rate", "shipping_methods.tax_total",
  ] })
  for (const i of (c as any).items) log.info(`LINE ${i.title} | price ${i.unit_price} incl=${i.is_tax_inclusive} disc=${(i.adjustments ?? []).map((a: any) => a.amount)} | rate ${(i.tax_lines ?? []).map((t: any) => t.rate + "@" + t.provider_id)} | tax ${i.tax_total}`)
  for (const s of (c as any).shipping_methods) log.info(`SHIP ${s.amount} | rate ${(s.tax_lines ?? []).map((t: any) => t.rate)} | tax ${s.tax_total}`)
  log.info(`CART ${c.id} total ${(c as any).total} tax ${(c as any).tax_total}`)

  // Stay under the ₹15,000 COD cap: keep the kurta, silk metre and design line.
  const big = (c as any).items.filter((i: any) => Number(i.unit_price) > 10000).map((i: any) => i.id)
  await cartModule.softDeleteLineItems(big)
  await updateTaxLinesWorkflow(container).run({ input: { cart_id: cart.id } })
  const { result: pc } = await createPaymentCollectionForCartWorkflow(container).run({ input: { cart_id: cart.id } })
  await createPaymentSessionsWorkflow(container).run({ input: { payment_collection_id: (pc as any).id ?? (pc as any)[0]?.id, provider_id: "pp_system_default", data: { external_payment: { source: "payu_link", replay: true } } } })
  const { result: done } = await completeCartWorkflow(container).run({ input: { id: cart.id } })
  const { updateOrderTaxLinesWorkflow } = await import("@medusajs/medusa/core-flows")
  const { data: [o0] } = await query.graph({ entity: "order", filters: { id: (done as any).id }, fields: ["id", "items.id", "shipping_methods.id"] })
  // Shipping-only recompute: the provider must find the order's goods itself.
  await updateOrderTaxLinesWorkflow(container).run({ input: { order_id: o0.id, shipping_method_ids: (o0 as any).shipping_methods.map((m: any) => m.id), item_ids: [] } as any })
  const { data: [o] } = await query.graph({ entity: "order", filters: { id: o0.id }, fields: ["id", "display_id", "tax_total", "items.title", "items.tax_lines.rate", "shipping_methods.tax_lines.rate", "shipping_methods.tax_total"] })
  for (const i of (o as any).items) log.info(`OLINE ${i.title} | rate ${(i.tax_lines ?? []).map((t: any) => t.rate)}`)
  for (const m of (o as any).shipping_methods) log.info(`OSHIP rate ${(m.tax_lines ?? []).map((t: any) => t.rate)} tax ${m.tax_total}`)
  log.info(`ORDER #${(o as any).display_id} tax ${(o as any).tax_total}`)
}
