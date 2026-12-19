import {
  draftBuyerMetadata,
  normaliseDraftCustomer,
  validateDraftItems,
} from "../partner-draft-orders"

describe("normaliseDraftCustomer", () => {
  it("a business keeps company + GSTIN (upper-cased)", () => {
    const c = normaliseDraftCustomer({
      type: "business",
      email: " Buyer@Kora.IN ",
      company_name: "Kora Studio",
      gstin: "24aaack0000a1z5",
    })
    expect(c).toMatchObject({ type: "business", email: "buyer@kora.in", company_name: "Kora Studio", gstin: "24AAACK0000A1Z5" })
  })

  it("a business without a company name is refused", () => {
    expect(() => normaliseDraftCustomer({ type: "business", email: "a@b.co" })).toThrow(/company name/)
  })

  it("a malformed GSTIN is refused, not stored", () => {
    expect(() =>
      normaliseDraftCustomer({ type: "business", company_name: "X", gstin: "12345" })
    ).toThrow(/not a valid GSTIN/)
  })

  it("an individual drops company and GSTIN even if sent", () => {
    const c = normaliseDraftCustomer({ type: "individual", company_name: "X", gstin: "24AAACK0000A1Z5" })
    expect(c.company_name).toBeUndefined()
    expect(c.gstin).toBeUndefined()
    expect(draftBuyerMetadata(c)).toEqual({ customer_type: "individual", created_via: "partner_draft_order" })
  })

  it("no type means individual", () => {
    expect(normaliseDraftCustomer({}).type).toBe("individual")
  })
})

describe("validateDraftItems", () => {
  it("accepts a catalogue line and a product made on the way", () => {
    const items = [
      { variant_id: "variant_1", quantity: 2, unit_price: 500 },
      { new_product: { title: "Shawl", price: 1200 }, quantity: 1 },
    ]
    expect(validateDraftItems(items as any)).toBe(items)
  })

  it.each([
    [[], /at least one item/],
    [[{ variant_id: "v", quantity: 0 }], /quantity of 1/],
    [[{ variant_id: "v", quantity: 1.5 }], /quantity of 1/],
    [[{ variant_id: "v", quantity: 1, unit_price: -1 }], /0 or more/],
    [[{ new_product: { title: " ", price: 10 }, quantity: 1 }], /needs a name/],
    [[{ new_product: { title: "Kurta", price: -5 }, quantity: 1 }], /price of 0 or more/],
    [[{ quantity: 1 }], /variant_id/],
  ])("refuses %j", (items, message) => {
    expect(() => validateDraftItems(items as any)).toThrow(message as RegExp)
  })
})
