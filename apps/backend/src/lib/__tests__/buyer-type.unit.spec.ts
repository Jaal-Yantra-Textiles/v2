import { resolveBuyerType } from "../buyer-type"

/**
 * #2949 (founder 2026-12-25) — business or individual buyer. Made-up GSTINs
 * (valid shape only).
 */
const GST_A = "29ABCDE1234F1Z5"
const GST_B = "07PQRST6789K1Z2"

describe("resolveBuyerType", () => {
  it("defaults to individual when nobody recorded a type", () => {
    expect(resolveBuyerType(null, null)).toEqual({ type: "individual", source: "default" })
    expect(resolveBuyerType({ metadata: {} }, { metadata: { gstin: GST_A } })).toEqual({
      type: "individual",
      source: "default",
    })
  })

  it("the order's type wins over the customer's", () => {
    const out = resolveBuyerType(
      { metadata: { customer_type: "individual" } },
      { metadata: { customer_type: "business", gstin: GST_A, company_name: "Acme" } }
    )
    expect(out).toEqual({ type: "individual", source: "order" })

    const biz = resolveBuyerType(
      { metadata: { customer_type: "business", gstin: GST_B, company_name: "Order Co" } },
      { metadata: { customer_type: "individual" } }
    )
    expect(biz).toEqual({ type: "business", source: "order", gstin: GST_B, company_name: "Order Co" })
  })

  it("falls back to the customer record's type and GSTIN", () => {
    expect(
      resolveBuyerType(
        { metadata: { created_via: "x" } },
        { metadata: { customer_type: "business", gstin: ` ${GST_A.toLowerCase()} `, company_name: "Acme" } }
      )
    ).toEqual({ type: "business", source: "customer", gstin: GST_A, company_name: "Acme" })
    expect(resolveBuyerType(null, { metadata: { customer_type: "individual" } })).toEqual({
      type: "individual",
      source: "customer",
    })
  })

  it("an order that says business borrows the GSTIN only from the same buyer's business record", () => {
    expect(
      resolveBuyerType(
        { metadata: { customer_type: "business" } },
        { metadata: { customer_type: "business", gstin: GST_A, company_name: "Acme" } }
      )
    ).toEqual({ type: "business", source: "order", gstin: GST_A, company_name: "Acme" })
    // The customer record says individual: its stray gstin is not used.
    const out = resolveBuyerType(
      { metadata: { customer_type: "business", company_name: "Order Co" } },
      { metadata: { customer_type: "individual", gstin: GST_A } }
    )
    expect(out.gstin).toBeUndefined()
    expect(out.type).toBe("business")
  })

  it("a malformed GSTIN is not used, and is reported", () => {
    const out = resolveBuyerType({ metadata: { customer_type: "business", gstin: "NOTAGSTIN" } }, null)
    expect(out).toEqual({ type: "business", source: "order", invalid_gstin: "NOTAGSTIN" })
  })

  it("a business with no GSTIN is still a business", () => {
    expect(resolveBuyerType(null, { metadata: { customer_type: "BUSINESS" }, company_name: "Acme" })).toEqual({
      type: "business",
      source: "customer",
      company_name: "Acme",
    })
  })

  it("with no type recorded, a company name makes a business (order first, then customer)", () => {
    expect(
      resolveBuyerType({ metadata: { company_name: "Order Co", gstin: GST_B } }, { company_name: "Acme", metadata: null })
    ).toEqual({
      type: "business",
      source: "order",
      inferred_from_company_name: true,
      company_name: "Order Co",
      gstin: GST_B,
    })
    expect(resolveBuyerType({ metadata: null }, { company_name: "Acme", metadata: { gstin: GST_A } })).toEqual({
      type: "business",
      source: "customer",
      inferred_from_company_name: true,
      company_name: "Acme",
      gstin: GST_A,
    })
    expect(resolveBuyerType({ metadata: {} }, { metadata: { company_name: "Meta Co" } })).toMatchObject({
      type: "business",
      source: "customer",
      company_name: "Meta Co",
    })
    // Blank company names do not count.
    expect(resolveBuyerType({ metadata: { company_name: "  " } }, { company_name: "" }).type).toBe("individual")
  })

  it("an explicit individual still wins over a company name", () => {
    expect(
      resolveBuyerType({ metadata: { customer_type: "individual", company_name: "Order Co" } }, { company_name: "Acme" })
    ).toEqual({ type: "individual", source: "order" })
    expect(
      resolveBuyerType({ metadata: { company_name: "Order Co" } }, { company_name: "Acme", metadata: { customer_type: "individual" } })
    ).toEqual({ type: "individual", source: "customer" })
  })
})
