import { zoneBelongsToFulfillmentSet } from "../zone-ownership"

describe("zoneBelongsToFulfillmentSet", () => {
  it("accepts a zone inside the named set", () => {
    expect(zoneBelongsToFulfillmentSet({ fulfillment_set: { id: "fuset_a" } }, "fuset_a")).toBe(true)
    expect(zoneBelongsToFulfillmentSet({ fulfillment_set_id: "fuset_a" }, "fuset_a")).toBe(true)
  })

  it("refuses a zone in another set", () => {
    expect(zoneBelongsToFulfillmentSet({ fulfillment_set: { id: "fuset_b" } }, "fuset_a")).toBe(false)
  })

  it("refuses a missing zone or missing set", () => {
    expect(zoneBelongsToFulfillmentSet(undefined, "fuset_a")).toBe(false)
    expect(zoneBelongsToFulfillmentSet({ fulfillment_set: null }, "fuset_a")).toBe(false)
    expect(zoneBelongsToFulfillmentSet({ fulfillment_set: { id: "fuset_a" } }, "")).toBe(false)
  })
})
