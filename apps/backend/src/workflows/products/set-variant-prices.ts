import { createStep, createWorkflow, StepResponse, WorkflowResponse } from "@medusajs/framework/workflows-sdk"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

import { conversionSources, planVariantPrices, type ExistingPrice, type PricePlan, type WantedPrice } from "../../lib/variant-prices/plan"
import { FX_RATES_MODULE } from "../../modules/fx_rates"
import type FxRatesService from "../../modules/fx_rates/service"
import { requestVariantPriceFanout } from "../fx/fanout-variant-prices"

/**
 * Set some of a variant's prices and leave the rest alone (#1966).
 *
 * Core's variant update takes the COMPLETE list of prices and deletes every row
 * whose id is not in it, so correcting one currency through it cost a variant
 * all its others. This writes row by row instead, then asks for the FX job:
 * core emits no event for a price write, so nothing else would convert it.
 */
export type SetVariantPricesInput = {
  product_id: string
  variant_id: string
  prices: WantedPrice[]
  /** Convert for this store only. Left out: every store that sells the product. */
  store_id?: string
}

type Loaded = { price_set_id: string | null; existing: ExistingPrice[]; store_ids: string[] }

export async function loadVariantPrices(container: MedusaContainer, productId: string, variantId: string): Promise<Loaded> {
  const query: any = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product_variants",
    filters: { id: variantId },
    fields: ["id", "product_id", "price_set.id", "product.sales_channels.id"],
  })
  const variant = data?.[0]
  if (!variant || variant.product_id !== productId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Variant ${variantId} not found on product ${productId}`)
  }
  const priceSetId = variant.price_set?.id ?? null
  let existing: ExistingPrice[] = []
  if (priceSetId) {
    const { data: rows } = await query.graph({
      entity: "price",
      filters: { price_set_id: priceSetId },
      fields: [
        "id", "amount", "currency_code", "min_quantity", "max_quantity", "rules_count", "price_list_id",
        "fx_price_meta.id", "fx_price_meta.base_currency", "fx_price_meta.base_amount",
      ],
    })
    existing = (rows ?? []).map((p: any) => ({ ...p, amount: Number(p.amount) }))
  }
  // A store is tied to its channel by a column, not a link: hence two reads.
  const channels = (variant.product?.sales_channels ?? []).map((c: any) => c?.id).filter(Boolean)
  const { data: stores } = channels.length
    ? await query.graph({ entity: "stores", filters: { default_sales_channel_id: channels }, fields: ["id"] })
    : { data: [] }
  return { price_set_id: priceSetId, existing, store_ids: (stores ?? []).map((s: any) => s.id) }
}

type Undo = { restore: Array<{ id: string; amount: number }>; added: string[]; price_set_id: string | null; variant_id: string }

const writePricesStep = createStep(
  "set-variant-prices-write",
  async (input: SetVariantPricesInput, { container }) => {
    const pricing: any = container.resolve(Modules.PRICING)
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    const loaded = await loadVariantPrices(container, input.product_id, input.variant_id)
    const plan = planVariantPrices(loaded.existing, input.prices)
    const undo: Undo = { restore: [], added: [], price_set_id: null, variant_id: input.variant_id }
    const written = [...plan.update, ...plan.unchanged].map(({ id, currency_code }) => ({ id, currency_code }))

    try {
      if (plan.update.length) {
        // By id only: `updatePriceSets` would delete every other price (#2827).
        await pricing.updatePrices(plan.update.map((u) => ({ id: u.id, amount: u.to })))
        undo.restore = plan.update.map((u) => ({ id: u.id, amount: u.from }))
      }
      if (plan.add.length) {
        const before = new Set(loaded.existing.map((p) => p.id))
        let set: any
        if (loaded.price_set_id) {
          set = await pricing.addPrices({ priceSetId: loaded.price_set_id, prices: plan.add })
        } else {
          // A variant made without prices may have no price set at all.
          ;[set] = await pricing.createPriceSets([{ prices: plan.add }])
          undo.price_set_id = set.id
          await link.create({
            [Modules.PRODUCT]: { variant_id: input.variant_id },
            [Modules.PRICING]: { price_set_id: set.id },
          })
        }
        const added = (set.prices ?? []).filter((p: any) => !before.has(p.id))
        undo.added = added.map((p: any) => p.id)
        written.push(...added.map((p: any) => ({ id: p.id, currency_code: p.currency_code })))
      }
    } catch (error) {
      await undoWrite(container, undo)
      throw error
    }
    const store_ids = input.store_id ? [input.store_id] : loaded.store_ids
    return new StepResponse({ ...loaded, store_ids, plan, written }, undo)
  },
  async (undo, { container }) => {
    if (undo) await undoWrite(container, undo)
  }
)

async function undoWrite(container: MedusaContainer, undo: Undo) {
  const pricing: any = container.resolve(Modules.PRICING)
  if (undo.price_set_id) {
    const link: any = container.resolve(ContainerRegistrationKeys.LINK)
    await link.dismiss({
      [Modules.PRODUCT]: { variant_id: undo.variant_id },
      [Modules.PRICING]: { price_set_id: undo.price_set_id },
    })
    await pricing.deletePriceSets([undo.price_set_id])
  } else if (undo.added.length) {
    await pricing.removePrices(undo.added)
  }
  if (undo.restore.length) await pricing.updatePrices(undo.restore)
}

/** A converted price that was just set by hand is nobody's to re-convert. */
const clearConvertedMarksStep = createStep(
  "set-variant-prices-clear-fx-marks",
  async (input: { plan: PricePlan }, { container }) => {
    const marked = input.plan.update.filter((u) => u.clear_meta_id)
    if (marked.length) {
      const link: any = container.resolve(ContainerRegistrationKeys.LINK)
      const fx = container.resolve(FX_RATES_MODULE) as FxRatesService
      await link.dismiss(
        marked.map((u) => ({
          [Modules.PRICING]: { price_id: u.id },
          [FX_RATES_MODULE]: { fx_price_meta_id: u.clear_meta_id },
        }))
      )
      await fx.deleteFxPriceMetas(marked.map((u) => u.clear_meta_id as string))
    }
    return new StepResponse({ cleared: marked.length })
  }
)

/** Last, and never a reason to undo the save: it only asks the worker. */
const requestConversionStep = createStep(
  "set-variant-prices-request-conversion",
  async (input: { written: Array<{ id: string; currency_code: string }>; existing: ExistingPrice[]; store_ids: string[] }, { container }) => {
    const priceIds = conversionSources(input.written, input.existing)
    const queued: string[] = []
    for (const storeId of input.store_ids) {
      const outcome = await requestVariantPriceFanout(container, { storeId, priceIds })
      if (outcome.queued) queued.push(storeId)
    }
    return new StepResponse({
      queued: queued.length > 0,
      ...(queued.length
        ? {}
        : { reason: input.store_ids.length ? "the conversion could not be queued" : "the product is in no store's sales channel" }),
    })
  }
)

export const setVariantPricesWorkflow = createWorkflow("set-variant-prices", (input: SetVariantPricesInput) => {
  const saved = writePricesStep(input)
  clearConvertedMarksStep(saved)
  const conversion = requestConversionStep(saved)
  return new WorkflowResponse({ plan: saved.plan, conversion })
})
export default setVariantPricesWorkflow
