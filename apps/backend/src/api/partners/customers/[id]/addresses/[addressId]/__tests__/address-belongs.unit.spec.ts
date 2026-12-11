import { assertAddressBelongsToCustomer } from "../address-belongs"

describe("assertAddressBelongsToCustomer", () => {
  it("passes for the customer's own address", () => {
    expect(() => assertAddressBelongsToCustomer({ customer_id: "cus_1" }, "cus_1")).not.toThrow()
  })

  it("NOT_FOUND for another customer's address", () => {
    try {
      assertAddressBelongsToCustomer({ customer_id: "cus_other" }, "cus_1")
      throw new Error("should have thrown")
    } catch (e: any) {
      expect(e.type).toBe("not_found")
    }
  })

  it("NOT_FOUND for a missing address or one with no customer", () => {
    expect(() => assertAddressBelongsToCustomer(null, "cus_1")).toThrow(/Address not found/)
    expect(() => assertAddressBelongsToCustomer(undefined, "cus_1")).toThrow(/Address not found/)
    expect(() => assertAddressBelongsToCustomer({ customer_id: null }, "cus_1")).toThrow(/Address not found/)
  })
})
