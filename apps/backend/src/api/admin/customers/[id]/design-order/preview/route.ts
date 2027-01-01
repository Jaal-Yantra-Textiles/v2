import { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { previewDeposit } from "./preview-deposit"
import { designLineQuantity } from "../../../../../../lib/design-orders/line-quantity"
import { estimateDesignCostWorkflow, type EstimateCostOutput } from "../../../../../../workflows/designs/estimate-design-cost"
import {
  productLineTitle,
  type ProductLineInput,
} from "../../../../../../workflows/designs/lib/product-lines"

type PreviewDesignOrderBody = {
  design_ids: string[]
  /** #2595 — shop products, priced by hand in the override currency. */
  product_lines?: ProductLineInput[]
  currency_code?: string
  /** Agreed per-design unit prices, major units — what create will charge. */
  price_overrides?: Record<string, number>
  /** Pieces per design; prices stay per piece. Default 1. */
  quantities?: Record<string, number>
  override_currency?: string
  /** #2645 — previewed, not saved: how a deposit would split this total. */
  deposit_pct?: number
  deposit_amount?: number
  balance_trigger?: "manual" | "dispatch"
}

type EstimatePreviewItem = {
  design_id: string
  name: string
  /**
   * null when the estimator had nothing to price from. Shown as a gap the admin
   * must fill, never as a zero — this preview is what someone reads before
   * deciding to bill a customer. #1564
   */
  total_estimated: number | null
  unit_price: number | null
  /** Pieces on the line. `unit_price` is per piece. */
  quantity: number
  /** Null when the design could not be priced. */
  line_total: number | null
  confidence: string
  material_cost: number
  production_cost: number
}

export const POST = async (
  req: MedusaRequest<PreviewDesignOrderBody>,
  res: MedusaResponse
) => {
  const {
    design_ids = [],
    product_lines = [],
    currency_code,
    price_overrides,
    quantities,
    override_currency,
    deposit_pct,
    deposit_amount,
    balance_trigger,
  } = req.validatedBody as PreviewDesignOrderBody
  /**
   * 🔴 The preview used to ignore `price_overrides`, which create applies. So
   * the one call meant to show the price BEFORE creating showed an estimate
   * (or "unpriceable") for a design the admin had already priced — seen on
   * 2026-11-22: a ₹1 override previewed as total 0, unpriceable. Same rule as
   * `create-draft-order-from-designs`: an override wins and skips the estimator.
   */
  const overrides = price_overrides || {}
  const orderCurrency = (currency_code || "inr").toLowerCase()
  const overrideCurrency = (override_currency || orderCurrency).toLowerCase()

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY) as any

  const estimates: EstimatePreviewItem[] = []

  for (const design_id of design_ids) {
    const { data: designs } = await query.graph({
      entity: "design",
      filters: { id: design_id },
      fields: ["id", "name"],
    })

    const design = designs?.[0]
    if (!design) {
      res.status(404).json({ message: `Design not found: ${design_id}` })
      return
    }

    if (design_id in overrides) {
      const price = Number(overrides[design_id])
      estimates.push({
        design_id,
        name: design.name,
        total_estimated: price,
        unit_price: price,
        quantity: designLineQuantity(quantities, design_id),
        line_total: price * designLineQuantity(quantities, design_id),
        confidence: "manual",
        material_cost: 0,
        production_cost: 0,
      })
      continue
    }

    const { result: costEstimate } = await estimateDesignCostWorkflow(
      req.scope
    ).run({ input: { design_id } }) as { result: EstimateCostOutput }

    estimates.push({
      design_id,
      name: design.name,
      total_estimated: costEstimate.total_estimated,
      unit_price: costEstimate.total_estimated,
      quantity: designLineQuantity(quantities, design_id),
      line_total:
        costEstimate.total_estimated == null
          ? null
          : costEstimate.total_estimated * designLineQuantity(quantities, design_id),
      confidence: costEstimate.confidence,
      material_cost: costEstimate.material_cost,
      production_cost: costEstimate.production_cost,
    })
  }

  /**
   * The total covers only what could actually be priced.
   *
   * ⚠️ Summing an unpriceable design as 0 would quietly understate the order —
   * the admin sees a total that looks complete and is not. `unpriceable` names
   * exactly what is missing from it, so the gap is visible rather than absorbed.
   */
  const unpriceable = estimates
    .filter((e) => e.unit_price == null)
    .map((e) => ({ design_id: e.design_id, name: e.name }))

  /**
   * #2595 — product lines, named as the buyer will see them. A variant that
   * isn't found is reported here; create refuses it.
   */
  const variantIds = [...new Set(product_lines.map((l) => l.variant_id))]
  const { data: variants = [] } = variantIds.length
    ? await query.graph({
        entity: "product_variant",
        filters: { id: variantIds },
        fields: ["id", "title", "product.title"],
      })
    : { data: [] }
  const variantById: Record<string, any> = {}
  for (const v of variants ?? []) if (v?.id) variantById[v.id] = v
  const productLines = product_lines.map((l) => {
    const v = variantById[l.variant_id]
    const quantity = l.quantity ?? 1
    return {
      variant_id: l.variant_id,
      found: Boolean(v),
      name: v ? productLineTitle(v.product?.title ?? "", v.title) : null,
      fulfil: l.fulfil,
      partner_id: l.partner_id ?? null,
      quantity,
      unit_price: l.price,
      line_total: l.price * quantity,
    }
  })

  const total =
    estimates.reduce((sum, e) => sum + (e.line_total ?? 0), 0) +
    productLines.reduce((sum, l) => sum + l.line_total, 0)

  res.json({
    /** #2645 — the split a deposit would make on this pre-tax total; null without one. */
    deposit: previewDeposit({
      total,
      complete: unpriceable.length === 0,
      deposit_pct,
      deposit_amount,
      balance_trigger,
    }),
    estimates,
    product_lines: productLines,
    currency_code: currency_code || "inr",
    total,
    unpriceable,
    /** False when any line has no price — the total is partial. */
    total_is_complete: unpriceable.length === 0,
    /**
     * Set when an override is in a different currency from the order. Create
     * converts it; this preview does not, so its total mixes currencies and
     * says so rather than quietly adding rupees to euros.
     */
    currency_note:
      (Object.keys(overrides).length || productLines.length) && overrideCurrency !== orderCurrency
        ? `Overrides are in ${overrideCurrency.toUpperCase()} and the order is in ${orderCurrency.toUpperCase()}; create converts them, this preview does not.`
        : null,
  })
}
