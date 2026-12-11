import { checkPartnerFulfillmentBody } from "../check-create-body"

const owned = new Set(["sloc_mine", "sloc_mine_2"])

describe("checkPartnerFulfillmentBody", () => {
  it("accepts an order + one of the store's own locations", () => {
    expect(
      checkPartnerFulfillmentBody({ order_id: "order_1", location_id: "sloc_mine_2" }, owned)
    ).toEqual({ orderId: "order_1", locationId: "sloc_mine_2" })
  })

  it("requires order_id", () => {
    expect(() => checkPartnerFulfillmentBody({ location_id: "sloc_mine" }, owned)).toThrow(
      /order_id is required/
    )
    expect(() =>
      checkPartnerFulfillmentBody({ order_id: "  ", location_id: "sloc_mine" }, owned)
    ).toThrow(/order_id is required/)
  })

  it("requires location_id", () => {
    expect(() => checkPartnerFulfillmentBody({ order_id: "order_1" }, owned)).toThrow(
      /location_id is required/
    )
  })

  it("refuses another store's location as NOT_FOUND", () => {
    try {
      checkPartnerFulfillmentBody({ order_id: "order_1", location_id: "sloc_theirs" }, owned)
      throw new Error("should have thrown")
    } catch (e: any) {
      expect(e.type).toBe("not_found")
    }
  })

  it("refuses everything when the store owns no locations", () => {
    expect(() =>
      checkPartnerFulfillmentBody({ order_id: "order_1", location_id: "sloc_mine" }, new Set())
    ).toThrow()
  })
})
