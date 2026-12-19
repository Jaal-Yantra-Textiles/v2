import { classifyInventoryItem, isFabricProduct } from "../inventory-item-kind"

/** #2935 — the partner Inventory page shows materials, not the catalogue. */
describe("classifyInventoryItem", () => {
  it("a raw material is a material, even when a product also uses it", () => {
    expect(classifyInventoryItem({ has_raw_material: true, products: [{ hs_code: "6302" }] })).toBe("material")
  })

  it("a partner's own stock row with no product is a material", () => {
    expect(classifyInventoryItem({ has_raw_material: false, products: [] })).toBe("material")
  })

  it("a bed sheet (HS 6302) is a finished product", () => {
    expect(classifyInventoryItem({ has_raw_material: false, products: [{ hs_code: "630231" }] })).toBe("product")
  })

  it("cotton yardage (HS 5208) is a fabric product", () => {
    expect(classifyInventoryItem({ has_raw_material: false, products: [{ hs_code: "5208" }] })).toBe("fabric_product")
  })

  it("is fabric when ANY of its products is fabric", () => {
    expect(
      classifyInventoryItem({ has_raw_material: false, products: [{ hs_code: "6205" }, { metadata: { unit: "metre" } }] })
    ).toBe("fabric_product")
  })
})

describe("isFabricProduct", () => {
  it("recognises fabric by HS heading, length unit, type or category", () => {
    expect(isFabricProduct({ hs_code: "5007.20" })).toBe(true)
    expect(isFabricProduct({ hs_code: "600490" })).toBe(true)
    expect(isFabricProduct({ hs_code: "5806" })).toBe(true)
    expect(isFabricProduct({ metadata: { unit: "Metre" } })).toBe(true)
    expect(isFabricProduct({ type_value: "Fabric" })).toBe(true)
    expect(isFabricProduct({ category_names: ["Handloom Yardage"] })).toBe(true)
  })

  it("does not call garments, home linen or yarn fabric", () => {
    expect(isFabricProduct({ hs_code: "6204" })).toBe(false)
    expect(isFabricProduct({ hs_code: "6302" })).toBe(false)
    expect(isFabricProduct({ hs_code: "5205" })).toBe(false) // cotton yarn
    expect(isFabricProduct({ metadata: { unit: "piece" }, type_value: "Shirt" })).toBe(false)
    expect(isFabricProduct(null)).toBe(false)
  })
})
