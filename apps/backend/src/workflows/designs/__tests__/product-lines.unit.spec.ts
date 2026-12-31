/**
 * #2595 — shop products on a design order. Nikhil's order is the case:
 * the Lion shirt (one of one, from stock), the Tangaliya shirt in M, and a
 * new trouser design.
 *
 * Run: TEST_TYPE=unit npx jest --testPathPattern="designs/__tests__/product-lines"
 */
import {
  chooseProductLineDesign,
  isProductLine,
  meaningfulVariantTitle,
  orderItemFromDesignCartLine,
  productCartLine,
  productLineFacts,
  productLineTitle,
  runPlanForDesignOrderLine,
} from "../lib/product-lines"
import { CreateDesignDraftOrderSchema } from "../../../api/admin/customers/[id]/design-order/validators"

const tangaliya = {
  id: "variant_M",
  title: "M",
  sku: "TWS-M",
  product: { id: "prod_tws", title: "Tangaliya Weave Shirt", thumbnail: "https://x/tws.jpg", design_ids: [] },
}
const VETO = { key: "no_auto_produce", reason: "design-order-convert" }

describe("product line naming", () => {
  it("puts the shop name and the size on the line (not the design's name)", () => {
    expect(productLineTitle("Tangaliya Weave Shirt", "M")).toBe("Tangaliya Weave Shirt (M)")
  })
  it("prints no size for Medusa's default variant", () => {
    expect(meaningfulVariantTitle("Default variant")).toBeNull()
    expect(meaningfulVariantTitle("Default Title")).toBeNull()
    expect(productLineTitle("Grey Merino Wool Shirt with Lion Embroidery", "Default variant")).toBe(
      "Grey Merino Wool Shirt with Lion Embroidery"
    )
  })
})

describe("chooseProductLineDesign", () => {
  it("uses the product's only design", () => {
    expect(chooseProductLineDesign({ product_title: "T", design_ids: ["d1"] })).toEqual({ ok: true, design_id: "d1" })
  })
  it("refuses a product with no design, and one under several unless one is named", () => {
    expect(chooseProductLineDesign({ product_title: "T", design_ids: [] }).ok).toBe(false)
    const several = chooseProductLineDesign({ product_title: "T", design_ids: ["d1", "d2"] })
    expect(several.ok).toBe(false)
    expect(chooseProductLineDesign({ product_title: "T", design_ids: ["d1", "d2"], asked: "d2" })).toEqual({
      ok: true,
      design_id: "d2",
    })
    expect(chooseProductLineDesign({ product_title: "T", design_ids: ["d1"], asked: "d9" }).ok).toBe(false)
  })
})

describe("productCartLine", () => {
  it("a from-stock line carries the variant (so checkout reserves the piece) and the shop facts", () => {
    const facts = productLineFacts({ variant_id: "variant_M", price: 4500, fulfil: "stock" }, tangaliya)
    const line = productCartLine({ design_id: "d_luong", unit_price: 4500, thumbnail: "https://x/tws.jpg", facts })
    expect(line).toMatchObject({
      title: "Tangaliya Weave Shirt (M)",
      product_title: "Tangaliya Weave Shirt",
      variant_title: "M",
      variant_sku: "TWS-M",
      variant_id: "variant_M",
      product_id: "prod_tws",
      unit_price: 4500,
      is_custom_price: true,
      requires_shipping: false,
      quantity: 1,
      metadata: { design_id: "d_luong", line_kind: "product", fulfil: "stock", product_variant_id: "variant_M" },
    })
    expect(line.metadata).not.toHaveProperty("make_partner_id")
  })

  it("a made-to-order line carries NO variant (an empty shelf must not refuse it) but keeps the partner", () => {
    const facts = productLineFacts(
      { variant_id: "variant_M", price: 4500, fulfil: "make", partner_id: "partner_bharani", quantity: 2 },
      tangaliya
    )
    const line = productCartLine({ design_id: "d_luong", unit_price: 4500, facts })
    expect(line).not.toHaveProperty("variant_id")
    expect(line.quantity).toBe(2)
    expect(line.metadata).toMatchObject({ fulfil: "make", make_partner_id: "partner_bharani", product_variant_id: "variant_M" })
  })
})

describe("orderItemFromDesignCartLine (admin convert)", () => {
  const base = { id: "cali_1", title: "Tangaliya Weave Shirt (M)", quantity: 1, unit_price: 4500, thumbnail: "https://x/tws.jpg" }

  it("a design line stays title-only, with the no-auto-produce veto", () => {
    const item = orderItemFromDesignCartLine({ ...base, metadata: { design_id: "d1" }, variant_id: null }, VETO)
    expect(item).not.toHaveProperty("variant_id")
    expect(item).not.toHaveProperty("thumbnail")
    expect(item.metadata).toMatchObject({ design_id: "d1", no_auto_produce: true, source_cart_line_item_id: "cali_1" })
  })

  it("a from-stock product line keeps its variant, so the order takes the piece out of stock", () => {
    const item = orderItemFromDesignCartLine(
      { ...base, variant_id: "variant_M", metadata: { design_id: "d1", line_kind: "product", fulfil: "stock", product_variant_id: "variant_M" } },
      VETO
    )
    expect(item).toMatchObject({ variant_id: "variant_M", thumbnail: "https://x/tws.jpg" })
  })

  it("a made-to-order product line gets no variant at convert", () => {
    const item = orderItemFromDesignCartLine(
      { ...base, variant_id: null, metadata: { design_id: "d1", line_kind: "product", fulfil: "make", product_variant_id: "variant_M" } },
      VETO
    )
    expect(item).not.toHaveProperty("variant_id")
    expect(isProductLine(item.metadata)).toBe(true)
  })
})

describe("runPlanForDesignOrderLine (produce door)", () => {
  it("makes nothing for a piece taken from stock", () => {
    expect(runPlanForDesignOrderLine({ line_kind: "product", fulfil: "stock" }, "partner_x")).toEqual({
      make: false,
      reason: "from_stock",
    })
  })
  it("a made-to-order line goes to ITS partner, with the product on the run", () => {
    expect(
      runPlanForDesignOrderLine(
        { line_kind: "product", fulfil: "make", product_id: "prod_tws", product_variant_id: "variant_M", make_partner_id: "partner_bharani" },
        "partner_order"
      )
    ).toEqual({ make: true, product_id: "prod_tws", variant_id: "variant_M", partner_id: "partner_bharani" })
  })
  it("falls back to the order's partner when the line names none; design lines behave as before", () => {
    expect(runPlanForDesignOrderLine({ line_kind: "product", fulfil: "make", product_id: "p" }, "partner_order")).toMatchObject({
      partner_id: "partner_order",
    })
    expect(runPlanForDesignOrderLine({ design_id: "d1" }, null)).toEqual({
      make: true,
      product_id: null,
      variant_id: null,
      partner_id: null,
    })
  })
})

describe("create body", () => {
  it("takes product lines with no designs (2 shop shirts) or both (Nikhil)", () => {
    expect(
      CreateDesignDraftOrderSchema.safeParse({
        product_lines: [
          { variant_id: "v1", price: 6000, fulfil: "stock" },
          { variant_id: "v2", price: 4500, fulfil: "make", partner_id: "p1" },
        ],
      }).success
    ).toBe(true)
    expect(
      CreateDesignDraftOrderSchema.safeParse({
        design_ids: ["d_trouser"],
        product_lines: [{ variant_id: "v1", price: 6000, fulfil: "stock" }],
      }).success
    ).toBe(true)
  })
  it("refuses an empty order, a zero price, and a partner on a from-stock line", () => {
    expect(CreateDesignDraftOrderSchema.safeParse({}).success).toBe(false)
    expect(CreateDesignDraftOrderSchema.safeParse({ design_ids: [] }).success).toBe(false)
    expect(
      CreateDesignDraftOrderSchema.safeParse({ product_lines: [{ variant_id: "v1", price: 0, fulfil: "stock" }] }).success
    ).toBe(false)
    expect(
      CreateDesignDraftOrderSchema.safeParse({
        product_lines: [{ variant_id: "v1", price: 10, fulfil: "stock", partner_id: "p1" }],
      }).success
    ).toBe(false)
  })
})
