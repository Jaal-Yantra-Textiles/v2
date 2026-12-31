import type { EstimateFacets } from "../lib/estimate"
import { fabricOptionsProblem, fabricPricesFromMaker, facetsInUse, makingIn, materialsInUse } from "../lib/fabric-options"
import { facetsForMaker, withMaterialText } from "../lib/sample"

const a = { inventory_item_id: "iitem_a", name: "Plain", metres_per_piece: 2, source: "jyt" as const }
const b = { inventory_item_id: "iitem_b", name: "Slub", metres_per_piece: 1.5, source: "own" as const }
const facets: EstimateFacets = { technique: "stitching", quantity: 2, materials: [a, b] }
const ask = (over: any = {}) => ({ pick_one_fabric: true, picked_fabric_id: null, facets, ...over })

describe("a sample whose fabric is picked later", () => {
  it("uses nothing until one is picked, then only that one; an ordinary request uses all", () => {
    expect(materialsInUse(ask())).toEqual([])
    expect(materialsInUse(ask({ picked_fabric_id: "iitem_b" }))).toEqual([b])
    expect(materialsInUse(ask({ picked_fabric_id: "iitem_gone" }))).toEqual([])
    expect(materialsInUse(ask({ pick_one_fabric: false, picked_fabric_id: "iitem_b" }))).toEqual([a, b])
  })

  it("carries only the picked fabric on, and keeps words the producer typed", () => {
    const listed = withMaterialText(facets, true)
    expect(listed.material).toBe("The producer picks one of these: Plain, Slub")
    expect(facetsInUse(ask({ facets: listed, picked_fabric_id: "iitem_a" }))).toMatchObject({ material: "Plain", materials: [a] })
    expect(facetsInUse(ask({ facets: { ...facets, material: "Soft linen" }, picked_fabric_id: "iitem_a" }))).toMatchObject({ material: "Soft linen" })
    expect(facetsInUse(ask({ pick_one_fabric: false }))).toBe(facets)
  })

  it("prices a fabric at the maker's own figure for it, else their one price", () => {
    const answer = { unit_price: 400, indicative_price: 850, setup_fee: 50, quantity: 2, fabric_prices: [{ inventory_item_id: "iitem_b", unit_price: 500 }] }
    expect(makingIn(answer, "iitem_a")).toEqual({ unit_price: 400, total: 850 })
    expect(makingIn(answer, "iitem_b")).toEqual({ unit_price: 500, total: 1050 })
    expect(makingIn(answer, null).total).toBe(850)
  })

  it("reads the maker's list by place, once each", () => {
    expect(fabricPricesFromMaker(ask(), undefined)).toEqual({})
    expect(fabricPricesFromMaker(ask(), [])).toEqual({ fabric_prices: null })
    expect(fabricPricesFromMaker(ask(), [{ option: 1, unit_price: 5 }])).toEqual({ fabric_prices: [{ inventory_item_id: "iitem_b", unit_price: 5 }] })
    expect(() => fabricPricesFromMaker(ask(), [{ option: 2, unit_price: 5 }])).toThrow(/not on this request/)
    expect(() => fabricPricesFromMaker(ask(), [{ option: 1, unit_price: 5 }, { option: 1, unit_price: 6 }])).toThrow(/one price for each/)
    expect(() => fabricPricesFromMaker(ask({ pick_one_fabric: false }), [{ option: 0, unit_price: 5 }])).toThrow(/one price for all/)
  })

  it("never shows the maker the stock item, and the pick only when told", () => {
    const seen: any = facetsForMaker(facets, 10, { picked_id: null })
    expect(seen).toMatchObject({ pick_one_fabric: true, picked_fabric: null })
    expect(JSON.stringify(seen)).not.toMatch(/iitem|source/)
    expect((facetsForMaker(facets, 10, { picked_id: "iitem_b" }) as any).picked_fabric).toBe("Slub")
    expect(facetsForMaker(facets, 10)).not.toHaveProperty("pick_one_fabric")
  })

  it("refuses a choice that makes no sense", () => {
    const ok = { pick_one_fabric: true, purpose: "sample" as const, materials: [a, b] }
    expect(fabricOptionsProblem(ok)).toBeNull()
    expect(fabricOptionsProblem({ ...ok, pick_one_fabric: false, purpose: "production", materials: [] })).toBeNull()
    expect(fabricOptionsProblem({ ...ok, purpose: "production" })).toMatch(/Only a sample/)
    expect(fabricOptionsProblem({ ...ok, after_inquiry_id: "dinq_1" })).toMatch(/first stage/)
    expect(fabricOptionsProblem({ ...ok, materials: [a, { ...b, inventory_item_id: null }] })).toMatch(/Add every fabric/)
    expect(fabricOptionsProblem({ ...ok, materials: [a, a] })).toMatch(/twice/)
  })
})
