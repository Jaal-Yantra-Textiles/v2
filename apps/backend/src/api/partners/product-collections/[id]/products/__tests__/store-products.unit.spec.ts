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

describe("productIdsOutsideChannel with partner-linked products", () => {
  const products = [
    { id: "prod_mine", sales_channels: [{ id: "sc_mine" }] },
    { id: "prod_proposal", sales_channels: [{ id: "sc_core" }] },
    { id: "prod_jyt", sales_channels: [{ id: "sc_core" }] },
  ]

  it("passes a product linked to the partner even outside the store channel", () => {
    expect(
      productIdsOutsideChannel(products, ["prod_mine", "prod_proposal"], "sc_mine", ["prod_proposal"])
    ).toEqual([])
  })

  it("passes a linked product when the store has no channel", () => {
    expect(productIdsOutsideChannel(products, ["prod_proposal"], null, ["prod_proposal"])).toEqual([])
  })

  it("still flags an unlinked foreign product and a linked id that no longer exists", () => {
    expect(
      productIdsOutsideChannel(products, ["prod_jyt", "prod_gone"], "sc_mine", ["prod_proposal", "prod_gone"])
    ).toEqual(["prod_jyt", "prod_gone"])
  })
})
