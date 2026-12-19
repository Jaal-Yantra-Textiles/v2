import { classifyInventoryItem, isBuyableByPartners } from "../inventory-item-kind"

/** #2935 — the owner opens products to other partners, per product. */
describe("classifyInventoryItem", () => {
  const none = new Set<string>()

  it("a raw material is a material, even when a product also uses it", () => {
    expect(classifyInventoryItem({ has_raw_material: true, product_ids: ["prod_sheet"], open_product_ids: none })).toBe("material")
  })

  it("a stock row with no product is the partner's own material", () => {
    expect(classifyInventoryItem({ has_raw_material: false, product_ids: [], open_product_ids: none })).toBe("material")
  })

  it("a product nobody opened is a product", () => {
    expect(classifyInventoryItem({ has_raw_material: false, product_ids: ["prod_sheet"], open_product_ids: none })).toBe("product")
  })

  it("a product the owner opened is open to partners", () => {
    expect(
      classifyInventoryItem({ has_raw_material: false, product_ids: ["prod_fabric"], open_product_ids: new Set(["prod_fabric"]) })
    ).toBe("open_to_partners")
  })

  it("opening a DIFFERENT product does not open this one", () => {
    expect(
      classifyInventoryItem({ has_raw_material: false, product_ids: ["prod_sheet"], open_product_ids: new Set(["prod_fabric"]) })
    ).toBe("product")
  })
})

describe("isBuyableByPartners", () => {
  it("materials and opened products are buyable; other products are not", () => {
    expect(isBuyableByPartners("material")).toBe(true)
    expect(isBuyableByPartners("open_to_partners")).toBe(true)
    expect(isBuyableByPartners("product")).toBe(false)
  })
})

import { productStockLabel } from "../../../../lib/partner-trade"

describe("productStockLabel", () => {
  it("names a product's stock row after the product", () => {
    expect(productStockLabel("Handloom bed sheet", "Queen")).toBe("Handloom bed sheet · Queen")
    expect(productStockLabel("Handloom bed sheet", "Default variant")).toBe("Handloom bed sheet")
    expect(productStockLabel("Handloom bed sheet", "Handloom bed sheet")).toBe("Handloom bed sheet")
    expect(productStockLabel("Handloom bed sheet", null)).toBe("Handloom bed sheet")
  })
})
