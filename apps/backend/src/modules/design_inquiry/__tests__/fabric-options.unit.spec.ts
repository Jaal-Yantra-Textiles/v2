import type { EstimateFacets } from "../lib/estimate"
import { fabricOptionsProblem, fabricPricesFromMaker, facetsInUse, fullOrderFabric, makingIn, materialWords, pickedFabric } from "../lib/fabric-options"
import { facetsForMaker, piecesIn, withMaterialText } from "../lib/sample"

const a = { inventory_item_id: "iitem_a", name: "Plain", metres_per_piece: 2, source: "jyt" as const }
const b = { inventory_item_id: "iitem_b", name: "Slub", metres_per_piece: 1.5, source: "own" as const }
const facets: EstimateFacets = { technique: "stitching", quantity: 2, materials: [a, b] }
const ask = (over: any = {}) => ({ fabric_mode: "pick_one", picked_fabric_id: null, facets, ...over })

describe("a sample whose fabric is picked later", () => {
  it("has no fabric until one is picked, then that one; an ordinary request never has a pick", () => {
    expect(pickedFabric(ask())).toBeNull()
    expect(pickedFabric(ask({ picked_fabric_id: "iitem_b" }))).toEqual(b)
    expect(pickedFabric(ask({ picked_fabric_id: "iitem_gone" }))).toBeNull()
    expect(pickedFabric(ask({ fabric_mode: "all", picked_fabric_id: "iitem_b" }))).toBeNull()
  })

  it("carries only the picked fabric on, and keeps words the producer typed", () => {
    const listed = withMaterialText(facets, "pick_one")
    expect(listed.material).toBe("The producer picks one of these: Plain, Slub")
    expect(facetsInUse(ask({ facets: listed, picked_fabric_id: "iitem_a" }))).toMatchObject({ material: "Plain", materials: [a] })
    expect(facetsInUse(ask({ facets: { ...facets, material: "Soft linen" }, picked_fabric_id: "iitem_a" }))).toMatchObject({ material: "Soft linen" })
    expect(facetsInUse(ask({ fabric_mode: "all" }))).toBe(facets)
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
    expect(() => fabricPricesFromMaker(ask({ fabric_mode: "all" }), [{ option: 0, unit_price: 5 }])).toThrow(/one price for all/)
  })

  it("never shows the maker the stock item, and the pick only when told", () => {
    const seen: any = facetsForMaker(facets, 10, { picked_id: null })
    expect(seen).toMatchObject({ pick_one_fabric: true, picked_fabric: null })
    expect(JSON.stringify(seen)).not.toMatch(/iitem|source/)
    expect((facetsForMaker(facets, 10, { picked_id: "iitem_b" }) as any).picked_fabric).toBe("Slub")
    expect(facetsForMaker(facets, 10)).not.toHaveProperty("pick_one_fabric")
  })

  it("refuses a choice that makes no sense", () => {
    const ok = { fabric_mode: "pick_one" as const, purpose: "sample" as const, materials: [a, b] }
    expect(fabricOptionsProblem(ok)).toBeNull()
    expect(fabricOptionsProblem({ ...ok, fabric_mode: "all", purpose: "production", materials: [] })).toBeNull()
    expect(fabricOptionsProblem({ ...ok, purpose: "production" })).toMatch(/Only a sample/)
    expect(fabricOptionsProblem({ ...ok, after_inquiry_id: "dinq_1" })).toMatch(/first stage/)
    expect(fabricOptionsProblem({ ...ok, materials: [a, { ...b, inventory_item_id: null }] })).toMatch(/Add every fabric/)
    expect(fabricOptionsProblem({ ...ok, materials: [a, a] })).toMatch(/twice/)
  })
})

describe("a sample made once in each fabric", () => {
  const [linen, cotton] = [{ ...a, pieces: 2 }, { ...b, pieces: 1 }]
  const each = { fabric_mode: "each" as const, purpose: "sample" as const, materials: [linen, cotton], quantity: 3 }
  const request = { fabric_mode: "each", picked_fabric_id: null as string | null, facets: { ...facets, quantity: 3, materials: [linen, cotton] } }

  it("takes two to six fabrics whose pieces add up, in one size, on a sample's first stage", () => {
    expect(fabricOptionsProblem(each)).toBeNull()
    for (const [over, why] of [
      [{ purpose: "production" }, /Only a sample/],
      [{ after_inquiry_id: "dinq_1" }, /first stage/],
      [{ materials: [linen] }, /at least two/],
      [{ materials: Array.from({ length: 7 }, (_, i) => ({ ...a, inventory_item_id: `iitem_${i}`, pieces: 1 })), quantity: 7 }, /at most 6/],
      [{ materials: [linen, { ...cotton, inventory_item_id: null }] }, /Add every fabric/],
      [{ materials: [linen, { ...linen, pieces: 1 }] }, /twice/],
      [{ materials: [linen, b] }, /how many pieces to make in Slub/],
      [{ quantity: 4 }, /add up to 3 pieces, and you asked for 4/],
      [{ sizes: [{ label: "M" }, { label: "L" }] }, /one size/],
    ] as const) {
      expect(fabricOptionsProblem({ ...each, ...over } as any)).toMatch(why)
    }
    // Pieces of one fabric mean nothing on any other request.
    expect(fabricOptionsProblem({ ...each, fabric_mode: "all" })).toMatch(/only said when/)
  })

  it("tells the maker the pieces and metres of each, and never the stock item", () => {
    const seen: any = facetsForMaker(request.facets, 60)
    expect(seen.materials).toEqual([
      { name: "Plain", metres_per_piece: 2, pieces: 2, metres: 4, you_supply: false },
      { name: "Slub", metres_per_piece: 1.5, pieces: 1, metres: 1.5, you_supply: false },
    ])
    expect(piecesIn(b as { pieces?: number }, 3)).toBe(3)
    expect(materialWords([linen, cotton], "each")).toBe("Plain (2 pieces), Slub (1 piece)")
  })

  it("goes on in the one fabric chosen, without the sample's pieces", () => {
    expect(fullOrderFabric(request)).toBeNull()
    const chosen = { ...request, picked_fabric_id: "iitem_b", facets: withMaterialText(request.facets, "each") }
    expect(facetsInUse(chosen)).toMatchObject({ material: "Slub", materials: [b] })
    expect(facetsInUse(chosen).materials![0]).not.toHaveProperty("pieces")
  })
})
