import { randomUUID } from "crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import { createProductsWorkflow, deleteProductsWorkflow, updateProductsWorkflow } from "@medusajs/medusa/core-flows"

import { DESIGN_MODULE } from "../../modules/designs"
import { decideInGstSlab, isShawlHsCode } from "../../modules/in-gst-tax/lib/slab"
import { deleteDesignWorkflow } from "../../workflows/designs/delete-design"
import { applyDesignProductPlan } from "../../workflows/designs/design-product-plan"
import { confirmHandmadeShawl } from "../gst/handmade-shawls"
import { resolveProductShippingProfileId } from "../partner-shipping-profile"

/**
 * #2608: the lines of a brief's quote, turned into products at mint.
 *
 * A piece becomes a design with its own product, at the price staff agreed. A
 * cost charged once becomes a plain product with no design, so an order starts
 * no maker's job for it.
 *
 * 🔴 The products are in NO sales channel: no shop lists them, so nobody else
 * can see what this buyer agreed to pay. They are published all the same,
 * because a cart refuses a draft product.
 */
export type MadeToOrderLine = {
  title: string | null
  size: string | null
  quantity: number
  agreed_unit_amount: unknown
  charged_once: boolean
  hs_code: string | null
  handmade_shawl: boolean
  quoted_unit_weight_grams: number | null
  note: string | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** A cost weighs nothing, but the delivery rate wants a weight on every line. */
const NO_WEIGHT_GRAMS = 1

/** What staff must still fill in, in words. */
export const madeToOrderProblems = (lines: MadeToOrderLine[]): string[] =>
  lines.flatMap((l, i) => {
    const name = l.title?.trim() || `Line ${i + 1}`
    return [
      ...(l.title?.trim() ? [] : [`${name}: give it a name.`]),
      ...(Number(l.agreed_unit_amount) > 0 ? [] : [`${name}: fill in the price.`]),
      ...(Number(l.quantity) > 0 ? [] : [`${name}: fill in the number of pieces.`]),
      ...(l.charged_once || Number(l.quoted_unit_weight_grams) > 0 ? [] : [`${name}: fill in the weight of one piece.`]),
      ...(l.handmade_shawl && !isShawlHsCode(l.hs_code) ? [`${name}: a handmade shawl needs HSN 6214 or 6117.`] : []),
    ]
  })

/**
 * Where the Indian GST rule gives another rate than staff agreed. A warning on
 * the draft page; the mint decides, from the tax it really gets.
 */
export const gstProblems = (lines: MadeToOrderLine[], rate: number | null): string[] =>
  rate == null
    ? []
    : lines.flatMap((l) => {
        if (!(Number(l.agreed_unit_amount) > 0)) return []
        const real = decideInGstSlab({
          unit_price: Number(l.agreed_unit_amount),
          quantity: Number(l.quantity) || 1,
          is_tax_inclusive: false,
          hs_code: l.hs_code,
          handmade_shawl: l.handmade_shawl,
        }).rate
        return real === rate ? [] : [`${l.title}: GST is ${real}% for this price and HSN, and ${rate}% was agreed.`]
      })

/** Does a price stored in this currency already contain GST? The same setting the cart reads. */
const pricesIncludeGst = async (container: MedusaContainer, currency: string): Promise<boolean> => {
  const pricing: any = container.resolve(Modules.PRICING)
  const [pref] = await pricing.listPricePreferences({ attribute: "currency_code", value: currency })
  return Boolean(pref?.is_tax_inclusive)
}

const originCountry = async (container: MedusaContainer, storeId: string | null) => {
  if (!storeId) return null
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data: stores } = await query.graph({ entity: "stores", fields: ["id", "default_location_id", "default_sales_channel_id"], filters: { id: storeId } })
  const store = stores?.[0]
  if (!store?.default_location_id) return { store, country: null }
  const { data } = await query.graph({ entity: "stock_location", fields: ["id", "address.country_code"], filters: { id: store.default_location_id } })
  return { store, country: String(data?.[0]?.address?.country_code ?? "").toLowerCase() || null }
}

/**
 * Create the products. `undo` removes every one of them; the caller runs it
 * when the mint fails, and this runs it itself when it cannot finish.
 */
export const makeMadeToOrderLines = async (
  container: MedusaContainer,
  input: {
    lines: MadeToOrderLine[]
    store_id: string | null
    currency_code: string
    destination_country_code: string
    agreed_gst_rate: number | null
    actor: string | null
  }
) => {
  const problems = madeToOrderProblems(input.lines)
  if (problems.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, problems.join(" "))

  const currency = input.currency_code.toLowerCase()
  const from = await originCountry(container, input.store_id)
  const channel = from?.store?.default_sales_channel_id
  if (!channel) throw new MedusaError(MedusaError.Types.INVALID_DATA, "This partner's store has no sales channel, so it cannot be quoted for.")
  const domestic = from?.country === input.destination_country_code.toLowerCase()
  const inclusive = await pricesIncludeGst(container, currency)
  // Goods that leave the country carry no GST, so none is put into their price.
  const gst = domestic ? input.agreed_gst_rate : null
  if (domestic && inclusive && gst == null) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Set the GST rate first: this store's prices include GST.")
  }
  // 🔑 Not rounded to paise: 20 pieces of a rounded price can be a few paise off the total the buyer saw on the brief.
  const listed = (l: MadeToOrderLine) => {
    const amount = Number(l.agreed_unit_amount)
    return inclusive && gst ? Number(((amount * (100 + gst)) / 100).toFixed(6)) : amount
  }

  const designs: string[] = []
  const products: string[] = []
  const undo = async () => {
    const logger: any = container.resolve(ContainerRegistrationKeys.LOGGER)
    const quietly = (what: string, p: Promise<unknown>) => p.catch((e: any) => logger.error(`[brief-quote] could not remove ${what}: ${e?.message ?? e}`))
    if (products.length) await quietly(`products ${products.join(", ")}`, deleteProductsWorkflow(container).run({ input: { ids: products } }))
    for (const id of designs) await quietly(`design ${id}`, deleteDesignWorkflow(container).run({ input: { id } }))
  }

  try {
    const made: Array<{ variant_id: string; design_id?: string; quantity: number; position: number; note: string | null; unit_weight_grams: number; charged_once: boolean }> = []
    for (const [position, l] of input.lines.entries()) {
      const title = l.title!.trim()
      const unit_price = listed(l)
      const common = { quantity: Number(l.quantity), position, note: l.note, charged_once: l.charged_once }
      let product_id: string
      if (l.charged_once) {
        const { result } = await createProductsWorkflow(container).run({
          input: {
            products: [
              {
                title,
                handle: `once-${randomUUID()}`,
                status: "published",
                shipping_profile_id: await resolveProductShippingProfileId(container, [channel]),
                options: [{ title: "Type", values: ["Once"] }],
                variants: [{ title: "Once", manage_inventory: false, options: { Type: "Once" }, prices: [{ amount: unit_price, currency_code: currency }] }],
              },
            ],
          },
        })
        product_id = result[0].id
        products.push(product_id)
        made.push({ ...common, variant_id: result[0].variants[0].id, unit_weight_grams: NO_WEIGHT_GRAMS })
      } else {
        const design = await (container.resolve(DESIGN_MODULE) as any).createDesigns({
          name: title,
          description: [l.size, l.note].filter(Boolean).join("\n") || title,
          design_type: "Custom",
          status: "Approved",
        })
        designs.push(design.id)
        const out = await applyDesignProductPlan(container, {
          design_id: design.id,
          // 🔴 Not the agreed price: this field is what a piece COSTS, and nobody has said.
          estimated_cost: 0,
          unit_price,
          currency_code: currency,
          made_to_order: true,
          unlisted: true,
          sales_channel_id: channel,
          size_label: l.size,
        })
        product_id = out.product_id
        products.push(product_id)
        made.push({ ...common, variant_id: out.variant_id, design_id: design.id, unit_weight_grams: Number(l.quoted_unit_weight_grams) })
      }
      if (l.hs_code) await updateProductsWorkflow(container).run({ input: { selector: { id: product_id }, update: { hs_code: l.hs_code } } })
      if (l.handmade_shawl) await confirmHandmadeShawl(container, { product_id, handmade: true, note: "Confirmed on a quote made from a brief", actor: input.actor })
    }
    return {
      lines: made,
      agreed: { gst_rate: gst, goods_total: round2(input.lines.reduce((n, l) => n + listed(l) * Number(l.quantity), 0)) },
      undo,
    }
  } catch (e) {
    await undo()
    throw e
  }
}
