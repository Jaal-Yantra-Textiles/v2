import {
  EnquiryFormValues,
  nextSupplierIds,
  parseCountry,
  parseEmail,
  parseQuantity,
  supplierChangeSummary,
  toCreateEnquiryBody,
  validateEnquiryForm,
  withoutProducer,
} from "../enquiry-form"

/**
 * #2856 — the producer is the buyer and can never supply its own enquiry, and
 * suppliers who already quoted or declined are never dropped by an edit.
 * Assertions are about what is SENT.
 */
const base = (over: Partial<EnquiryFormValues> = {}): EnquiryFormValues => ({
  producer: { id: "p_prod", name: "Producer" },
  title: "5 Pashminas",
  details: "",
  quantity: "",
  country: "",
  forCustomer: "",
  shipCity: "",
  shipPostcode: "",
  suppliers: [{ id: "p_a", name: "A" }],
  ...over,
})

describe("withoutProducer", () => {
  it("drops the producer and repeats, keeps order", () => {
    expect(
      withoutProducer([{ id: "p_a" }, { id: "p_prod" }, { id: "p_b" }, { id: "p_a" }], "p_prod").map((p) => p.id)
    ).toEqual(["p_a", "p_b"])
  })

  it("keeps everyone when there is no producer yet", () => {
    expect(withoutProducer([{ id: "p_a" }], null)).toHaveLength(1)
  })
})

describe("parseQuantity / parseCountry", () => {
  it("empty is null, bad is flagged", () => {
    expect(parseQuantity("")).toBeNull()
    expect(parseQuantity(" 5 ")).toBe(5)
    expect(parseQuantity("0")).toBeNaN()
    expect(parseQuantity("2.5")).toBeNaN()
    expect(parseCountry("")).toBeNull()
    expect(parseCountry("IN")).toBe("in")
    expect(parseCountry("IND")).toBeUndefined()
  })
})

describe("validateEnquiryForm", () => {
  it("passes a minimal valid form", () => {
    expect(validateEnquiryForm(base())).toEqual({})
  })

  it("rejects the producer as a supplier", () => {
    const errors = validateEnquiryForm(base({ suppliers: [{ id: "p_prod", name: "Producer" }, { id: "p_a", name: "A" }] }))
    expect(errors.suppliers).toMatch(/producer/i)
  })

  it("needs a producer, a title and at least one supplier", () => {
    const errors = validateEnquiryForm(base({ producer: null, title: " ", suppliers: [] }))
    expect(Object.keys(errors).sort()).toEqual(["producer", "suppliers", "title"])
  })
})

describe("toCreateEnquiryBody", () => {
  it("sends trimmed, typed fields and supplier ids", () => {
    expect(
      toCreateEnquiryBody(
        base({ title: " Shawls ", details: "  ", quantity: "5", country: "AU", suppliers: [{ id: "p_a", name: "A" }, { id: "p_b", name: "B" }] })
      )
    ).toEqual({
      buyer_partner_id: "p_prod",
      title: "Shawls",
      details: null,
      quantity: 5,
      destination_country_code: "au",
      for_customer_name: null,
      for_customer_email: null,
      for_customer_phone: null,
      ship_to_address_1: null,
      ship_to_city: null,
      ship_to_postal_code: null,
      supplier_partner_ids: ["p_a", "p_b"],
    })
  })

  it("sends the end customer and ship-to, trimmed", () => {
    const body = toCreateEnquiryBody(
      base({
        forCustomer: " Richa ",
        forCustomerEmail: " Richa@Example.com ",
        forCustomerPhone: " 98450 00000 ",
        shipAddress: " 12 MG Road ",
        shipCity: " Bengaluru ",
        shipPostcode: " 560001 ",
      })
    )
    expect(body.for_customer_name).toBe("Richa")
    expect(body.for_customer_email).toBe("richa@example.com")
    expect(body.for_customer_phone).toBe("98450 00000")
    expect(body.ship_to_address_1).toBe("12 MG Road")
    expect(body.ship_to_city).toBe("Bengaluru")
    expect(body.ship_to_postal_code).toBe("560001")
  })
})

describe("customer email", () => {
  it("blank is fine (quotes go to the producer); a malformed one is refused", () => {
    expect(validateEnquiryForm(base({ forCustomerEmail: "" }))).toEqual({})
    expect(validateEnquiryForm(base({ forCustomerEmail: "richa" })).forCustomerEmail).toBeTruthy()
    expect(parseEmail("")).toBeNull()
    expect(parseEmail("richa@")).toBeUndefined()
  })
})

describe("supplier edits", () => {
  const rows = [
    { supplier_partner_id: "p_quoted", status: "quoted" as const },
    { supplier_partner_id: "p_declined", status: "declined" as const },
    { supplier_partner_id: "p_inv", status: "invited" as const },
  ]

  it("always sends quoted/declined suppliers, never the producer", () => {
    const ids = nextSupplierIds(rows, [{ id: "p_new", name: "New" }, { id: "p_prod", name: "P" }], "p_prod")
    expect(ids).toEqual(["p_quoted", "p_declined", "p_new"])
  })

  it("reports added and removed, and never lists a locked supplier as removed", () => {
    const ids = nextSupplierIds(rows, [{ id: "p_new", name: "New" }], "p_prod")
    expect(supplierChangeSummary(rows, ids)).toEqual({ added: ["p_new"], removed: ["p_inv"] })
    expect(supplierChangeSummary(rows, ["p_inv"]).removed).toEqual([])
  })
})
