import { productBodyEntityIds } from "../body-entity-ids"

describe("productBodyEntityIds", () => {
  it("returns nothing for a body with no collection or categories", () => {
    expect(productBodyEntityIds({ title: "Shawl", type_id: "ptyp_1" })).toEqual({
      collectionIds: [],
      categoryIds: [],
    })
  })

  it("returns the collection id", () => {
    expect(productBodyEntityIds({ collection_id: "pcol_1" }).collectionIds).toEqual(["pcol_1"])
  })

  it("ignores a null collection id", () => {
    expect(productBodyEntityIds({ collection_id: null }).collectionIds).toEqual([])
  })

  it("collects category ids from both shapes, de-duplicated", () => {
    expect(
      productBodyEntityIds({
        categories: [{ id: "pcat_1" }, { id: "pcat_2" }, {}],
        category_ids: ["pcat_2", "pcat_3"],
      }).categoryIds
    ).toEqual(["pcat_1", "pcat_2", "pcat_3"])
  })

  it("tolerates a missing body", () => {
    expect(productBodyEntityIds(undefined)).toEqual({ collectionIds: [], categoryIds: [] })
  })
})
