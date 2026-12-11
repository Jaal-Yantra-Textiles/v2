import { productIdsOutsideChannel } from "../store-products"

describe("productIdsOutsideChannel", () => {
  const products = [
    { id: "prod_mine", sales_channels: [{ id: "sc_mine" }, { id: "sc_core" }] },
    { id: "prod_jyt", sales_channels: [{ id: "sc_core" }] },
    { id: "prod_bare", sales_channels: null },
  ]

  it("passes products sold in the partner's channel", () => {
    expect(productIdsOutsideChannel(products, ["prod_mine"], "sc_mine")).toEqual([])
  })

  it("flags another store's product, a product with no channel, and an unknown id", () => {
    expect(
      productIdsOutsideChannel(products, ["prod_mine", "prod_jyt", "prod_bare", "prod_ghost"], "sc_mine")
    ).toEqual(["prod_jyt", "prod_bare", "prod_ghost"])
  })

  it("flags everything when the store has no channel", () => {
    expect(productIdsOutsideChannel(products, ["prod_mine"], null)).toEqual(["prod_mine"])
  })

  it("passes an empty list", () => {
    expect(productIdsOutsideChannel(products, [], "sc_mine")).toEqual([])
  })
})
