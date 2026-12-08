/**
 * #2595 — a design order can carry a SHOP PRODUCT (one variant) beside its
 * design lines, instead of minting a design to hold something we already sell.
 *
 * Chirag's order (cart_01M848BJNG33HRZNFFCD1WFXN1) is the case: two shirts we
 * already list plus one new trouser. Going through designs only, the Lion shirt
 * was refused (its design was locked by another buyer's completed order), the
 * Tangaliya shirt went out named after its design ("Luong Shirt"), no size was
 * recorded and no stock moved.
 *
 * ## The shape (founder's choice, 2026-12-08: "link via product's design")
 *
 * A product line is still linked to the design behind its product, so every
 * screen that finds design-order lines through the design↔line link (list,
 * detail, amend, deposit, convert) keeps working. What makes it a product line
 * is `metadata.line_kind = "product"`, and that changes four things:
 *
 * - **name:** the shop name plus the size, e.g. "Tangaliya Weave Shirt (M)",
 *   with the product's photo, not the design's;
 * - **blocking:** the "design already in checkout" rule ignores it both ways.
 *   It sells one physical piece, not the design;
 * - **from stock:** the line carries `variant_id`, so Medusa reserves the
 *   piece when the order is placed (buyer's checkout or admin convert) and the
 *   shop stops overselling it;
 * - **make to order:** no `variant_id` (an empty shelf must not refuse the
 *   order); the produce door makes a run for that product with the partner
 *   picked on the line.
 */

export const PRODUCT_LINE_KIND = "product" as const

export type ProductLineFulfil = "stock" | "make"

/** One product line as the admin asks for it. */
export type ProductLineInput = {
  variant_id: string
  /** Unit price, in `override_currency` (else the cart's currency). */
  price: number
  quantity?: number
  fulfil: ProductLineFulfil
  /** Make to order: who makes it. */
  partner_id?: string | null
  /** Only when the product sits under several designs. */
  design_id?: string | null
}

/** What the resolver read about the variant. */
export type ResolvedVariant = {
  id: string
  title?: string | null
  sku?: string | null
  manage_inventory?: boolean | null
  product: {
    id: string
    title: string
    thumbnail?: string | null
    design_ids: string[]
  }
}

/** The product-line part of a line estimate. */
export type ProductLineFacts = {
  variant_id: string
  product_id: string
  product_title: string
  variant_title: string | null
  sku: string | null
  quantity: number
  fulfil: ProductLineFulfil
  partner_id: string | null
}

const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "")

/**
 * A variant title worth printing. Medusa names the only variant of a
 * size-less product "Default variant" / "Default Title"; that is not a size.
 */
export function meaningfulVariantTitle(title: unknown): string | null {
  const t = clean(title)
  if (!t) return null
  if (/^default( variant| title)?$/i.test(t)) return null
  return t
}

/**
 * The line's name: what the shop calls it, plus the size. The size goes in
 * the TITLE (not only `variant_title`) because the buyer's email and the
 * converted order carry the title alone.
 */
export function productLineTitle(productTitle: string, variantTitle: unknown): string {
  const size = meaningfulVariantTitle(variantTitle)
  const name = clean(productTitle) || "Product"
  return size ? `${name} (${size})` : name
}

/**
 * Which design the line hangs on. A product with exactly one design uses it; a
 * product under several needs the caller to name one (picking `[0]` would make
 * the line's design depend on row order); a product with none cannot go on a
 * design order until #1871 lets the cart stand without a design.
 */
export function chooseProductLineDesign(input: {
  product_title: string
  design_ids: string[]
  asked?: string | null
}):
  | { ok: true; design_id: string }
  | { ok: false; message: string } {
  const ids = [...new Set((input.design_ids ?? []).filter(Boolean))]
  const asked = clean(input.asked)
  if (asked) {
    if (ids.includes(asked)) return { ok: true, design_id: asked }
    return {
      ok: false,
      message: `"${input.product_title}" is not linked to design ${asked}. Its designs: ${ids.join(", ") || "none"}.`,
    }
  }
  if (ids.length === 1) return { ok: true, design_id: ids[0] }
  if (!ids.length) {
    return {
      ok: false,
      message: `"${input.product_title}" has no design behind it, so it can't go on a design order yet. Link it to a design first (relink_design_product).`,
    }
  }
  return {
    ok: false,
    message: `"${input.product_title}" belongs to ${ids.length} designs (${ids.join(", ")}). Say which with design_id on the line.`,
  }
}

/** PURE: the product-line facts from the request line + the variant read. */
export function productLineFacts(
  line: ProductLineInput,
  variant: ResolvedVariant
): ProductLineFacts {
  const qty = Math.max(1, Math.floor(Number(line.quantity ?? 1)) || 1)
  return {
    variant_id: variant.id,
    product_id: variant.product.id,
    product_title: clean(variant.product.title) || "Product",
    variant_title: meaningfulVariantTitle(variant.title),
    sku: clean(variant.sku) || null,
    quantity: qty,
    fulfil: line.fulfil,
    partner_id: line.fulfil === "make" ? clean(line.partner_id) || null : null,
  }
}

/**
 * PURE: the cart line for a product line.
 *
 * `requires_shipping` stays false for the same reason as design lines (#1195:
 * `validateShippingStep` at checkout); order.placed repairs it from the
 * product's shipping profile.
 */
export function productCartLine(input: {
  design_id: string
  unit_price: number
  thumbnail?: string | null
  facts: ProductLineFacts
  original?: { amount: number; currency: string } | null
}) {
  const f = input.facts
  return {
    title: productLineTitle(f.product_title, f.variant_title),
    product_title: f.product_title,
    variant_title: f.variant_title,
    variant_sku: f.sku,
    thumbnail: input.thumbnail ?? null,
    unit_price: input.unit_price,
    is_custom_price: true,
    requires_shipping: false,
    quantity: f.quantity,
    // From stock only: a variant on the line is what makes Medusa check and
    // reserve stock when the order is placed. A make-to-order piece has none
    // on the shelf, and a variant here would refuse the order.
    ...(f.fulfil === "stock" ? { variant_id: f.variant_id, product_id: f.product_id } : {}),
    metadata: {
      design_id: input.design_id,
      line_kind: PRODUCT_LINE_KIND,
      fulfil: f.fulfil,
      product_id: f.product_id,
      product_variant_id: f.variant_id,
      ...(f.partner_id ? { make_partner_id: f.partner_id } : {}),
      cost_confidence: "manual",
      ...(input.original
        ? { original_currency: input.original.currency, original_amount: input.original.amount }
        : {}),
    },
  }
}

export function isProductLine(metadata: unknown): boolean {
  return (metadata as any)?.line_kind === PRODUCT_LINE_KIND
}

export function productLineFulfil(metadata: unknown): ProductLineFulfil | null {
  if (!isProductLine(metadata)) return null
  const f = (metadata as any)?.fulfil
  return f === "stock" || f === "make" ? f : null
}

/**
 * PURE: the order item a design-order cart line becomes at admin convert.
 *
 * Design lines stay TITLE-ONLY as before. A from-stock product line keeps its
 * `variant_id`, so `createOrderWorkflow` checks the stock and the draft-order
 * convert reserves it. Every product line keeps its photo.
 */
export function orderItemFromDesignCartLine(
  li: {
    id: string
    title: string
    quantity: number
    unit_price: number
    metadata?: Record<string, unknown> | null
    variant_id?: string | null
    thumbnail?: string | null
  },
  veto: { key: string; reason: string }
) {
  const base = {
    title: li.title,
    quantity: li.quantity,
    unit_price: li.unit_price,
    metadata: {
      ...(li.metadata || {}),
      source_cart_line_item_id: li.id,
      [veto.key]: true,
      no_auto_produce_reason: veto.reason,
    },
  }
  if (!isProductLine(li.metadata)) return base
  const variantId =
    productLineFulfil(li.metadata) === "stock"
      ? clean(li.variant_id) || clean((li.metadata as any)?.product_variant_id)
      : ""
  return {
    ...base,
    ...(li.thumbnail ? { thumbnail: li.thumbnail } : {}),
    ...(variantId ? { variant_id: variantId } : {}),
  }
}

/**
 * PURE: what the produce door does with one order line.
 *
 * - from stock → nothing to make;
 * - make to order → a run for the product, with the partner picked on the
 *   line (more specific than one named for the whole order, which fills in
 *   when the line has none);
 * - a design line → a run for the design, as before.
 */
export function runPlanForDesignOrderLine(
  metadata: unknown,
  orderPartnerId?: string | null
):
  | { make: false; reason: "from_stock" }
  | {
      make: true
      product_id: string | null
      variant_id: string | null
      partner_id: string | null
    } {
  const fulfil = productLineFulfil(metadata)
  if (fulfil === "stock") return { make: false, reason: "from_stock" }
  const m = (metadata as any) ?? {}
  const orderPartner = clean(orderPartnerId) || null
  if (fulfil === "make") {
    return {
      make: true,
      product_id: clean(m.product_id) || null,
      variant_id: clean(m.product_variant_id) || null,
      partner_id: clean(m.make_partner_id) || orderPartner,
    }
  }
  return { make: true, product_id: null, variant_id: null, partner_id: orderPartner }
}
