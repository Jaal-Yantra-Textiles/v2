import { shouldDeletePlatformCustomer } from "../customer-delete-decision"

describe("shouldDeletePlatformCustomer", () => {
  it("deletes a guest row only this store used, with no orders", () => {
    expect(
      shouldDeletePlatformCustomer({ otherStoreLinks: 0, hasAccount: false, hasOrders: false })
    ).toBe(true)
  })

  it("keeps a row another store still links (adopted customer)", () => {
    expect(
      shouldDeletePlatformCustomer({ otherStoreLinks: 1, hasAccount: false, hasOrders: false })
    ).toBe(false)
  })

  it("keeps a registered account", () => {
    expect(
      shouldDeletePlatformCustomer({ otherStoreLinks: 0, hasAccount: true, hasOrders: false })
    ).toBe(false)
  })

  it("keeps a customer with orders (e.g. our main store's buyer, which has no store link)", () => {
    expect(
      shouldDeletePlatformCustomer({ otherStoreLinks: 0, hasAccount: false, hasOrders: true })
    ).toBe(false)
  })
})
