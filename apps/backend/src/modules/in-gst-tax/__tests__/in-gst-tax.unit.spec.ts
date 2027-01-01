import { decideInGstSlab, isFabricHsCode, shippingRate } from "../lib/slab"
import InGstTaxProvider from "../service"

describe("India GST slab (#2973)", () => {
  const incl = (unit_price: number, extra: Partial<Parameters<typeof decideInGstSlab>[0]> = {}) =>
    decideInGstSlab({ unit_price, quantity: 1, is_tax_inclusive: true, ...extra })

  it("tax-inclusive prices: 5% up to ₹2,625 shown, 18% above", () => {
    expect(incl(2500).rate).toBe(5)
    expect(incl(2625).rate).toBe(5) // 2625 / 1.05 = 2500.00
    expect(incl(2626).rate).toBe(18)
    expect(incl(6200).rate).toBe(18)
  })

  it("GST-exclusive prices (design orders) compare as they are", () => {
    const ex = (p: number) =>
      decideInGstSlab({ unit_price: p, quantity: 1, is_tax_inclusive: false }).rate
    expect(ex(2500)).toBe(5)
    expect(ex(2501)).toBe(18)
    // #5020: every piece over ₹2,500
    expect(ex(6000)).toBe(18)
    expect(ex(10518.75 / 3)).toBe(18)
  })

  it("uses the price paid: a line discount spread over the pieces", () => {
    // 2 pieces at ₹3,000 with ₹1,000 off the line → ₹2,500 a piece → 5%
    expect(incl(3000, { quantity: 2, line_discount: 1000 }).rate).toBe(5)
    expect(incl(3000, { quantity: 2, line_discount: 0 }).rate).toBe(18)
  })

  it("fabric (HS 50–60) is 5% at any price; shawls (62) are not fabric", () => {
    expect(isFabricHsCode("5208")).toBe(true)
    expect(isFabricHsCode("57.02")).toBe(true)
    expect(isFabricHsCode("6214")).toBe(false)
    expect(incl(13860, { hs_code: "5007" }).rate).toBe(5)
    expect(incl(44000, { hs_code: "62149090" }).rate).toBe(18)
  })

  it("shipping takes the highest goods rate", () => {
    expect(shippingRate([5, 18, 5])).toBe(18)
    expect(shippingRate([5])).toBe(5)
    expect(shippingRate([])).toBe(5)
  })
})

describe("InGstTaxProvider.getTaxLines", () => {
  const def = { id: "txr_def", rate: 5, name: "GST", code: "", is_default: true } as any
  const tag = {
    id: "txr_tag",
    rate: 18,
    name: "India apparel/textile GST (>₹2,500)",
    code: "IN-GST-OVER-2500",
    is_default: false,
  } as any

  const provider = (rows: any[] = []) =>
    new InGstTaxProvider({
      __pg_connection__: { raw: jest.fn().mockResolvedValue({ rows }) },
    } as any)

  const item = (id: string, unit_price: number, rates: any[] = [def], quantity = 1) => ({
    line_item: { id, product_id: "prod_x", unit_price, quantity, currency_code: "inr" },
    rates,
  })
  const ship = (id: string, rates: any[] = [def]) => ({
    shipping_line: { id, shipping_option_id: "so_x", unit_price: 300 },
    rates,
  })

  it("design-order line with no product, GST-exclusive ₹6,000 → 18%, shipping follows", async () => {
    const p = provider([{ id: "cali_1", is_tax_inclusive: false, discount: 0, hs_code: null }])
    const lines: any[] = await p.getTaxLines(
      [item("cali_1", 6000)] as any,
      [ship("casm_1")] as any,
      {} as any
    )
    expect(lines.find((l) => l.line_item_id === "cali_1")?.rate).toBe(18)
    expect(lines.find((l) => l.shipping_line_id === "casm_1")?.rate).toBe(18)
  })

  it("ignores the old 18% tag: a tagged fabric metre at ₹860 is 5%", async () => {
    const p = provider([{ id: "cali_2", is_tax_inclusive: true, discount: 0, hs_code: null }])
    const lines: any[] = await p.getTaxLines([item("cali_2", 860, [def, tag])] as any, [], {} as any)
    expect(lines).toHaveLength(1)
    expect(lines[0].rate).toBe(5)
  })

  it("honours an explicit admin override rate", async () => {
    const custom = { id: "txr_c", rate: 12, name: "Special", code: "X", is_default: false } as any
    const p = provider()
    const lines: any[] = await p.getTaxLines([item("cali_3", 9000, [def, custom])] as any, [], {} as any)
    expect(lines[0].rate).toBe(12)
  })

  it("with no DB row (quote line) assumes INR inclusive, no discount", async () => {
    const p = provider([])
    const lines: any[] = await p.getTaxLines([item("q_1", 2600)] as any, [], {} as any)
    expect(lines[0].rate).toBe(5)
  })

  it("a DB error falls back to list price instead of failing checkout", async () => {
    const p = new InGstTaxProvider({
      __pg_connection__: { raw: jest.fn().mockRejectedValue(new Error("boom")) },
    } as any)
    const lines: any[] = await p.getTaxLines([item("cali_4", 4000)] as any, [], {} as any)
    expect(lines[0].rate).toBe(18)
  })
})

describe("recheckOrderGst on design order #5020 (prices before GST)", () => {
  const { recheckOrderGst } = require("../lib/recheck")
  const line = (id: string, unit_price: number, quantity = 1) => ({
    id, kind: "item", title: id, unit_price, quantity, discount: 0,
    is_tax_inclusive: false, hs_code: null, current_rate: 5,
  })
  it("moves GST from ₹1,399.94 to ₹5,039.78 (+₹3,639.84)", () => {
    const r = recheckOrderGst([
      line("blazer", 6000),
      line("shirts", 10518.75 / 3, 3),
      line("rajai", 4480),
      line("trouser", 3000),
      line("tweed", 4000),
    ])
    expect(r.tax_before).toBe(1399.94)
    expect(r.tax_after).toBe(5039.78)
    expect(r.changed).toHaveLength(5)
  })
  it("a store order (prices incl. GST) keeps its total", () => {
    const r = recheckOrderGst([
      { ...line("kurta", 2600), is_tax_inclusive: true, current_rate: 18 },
      { id: "sm", kind: "shipping", title: "ship", unit_price: 300, quantity: 1, discount: 0, is_tax_inclusive: true, hs_code: null, current_rate: 5 },
    ])
    expect(r.total_after).toBe(r.total_before)
    expect(r.lines.map((l: any) => l.new_rate)).toEqual([5, 5])
  })
})
