import {
  enquiryAcceptProblem,
  enquiryQuoteAddressing,
  enquiryQuotesGoTo,
  enquiryRoleFor,
  quoteAddressedTo,
  normaliseSupplierIds,
  pickPartnerContact,
  planSupplierSet,
  quoteLineTitle,
  shapeEnquiry,
  shapeQuoteSummary,
  supplierDeclineProblem,
  supplierQuoteProblem,
  supplierSetProblem,
  type EnquiryRow,
  type EnquirySupplierRow,
  type QuoteSummary,
} from "../enquiry"

const row = (over: Partial<EnquirySupplierRow> = {}): EnquirySupplierRow => ({
  id: "qenqs_1",
  supplier_partner_id: "p_a",
  status: "invited",
  quote_id: null,
  ...over,
})

const enquiry = (over: Partial<EnquiryRow> = {}): EnquiryRow => ({
  id: "qenq_1",
  buyer_partner_id: "p_buyer",
  title: "5 Pashminas",
  details: null,
  quantity: 5,
  destination_country_code: "in",
  status: "open",
  created_by_type: "admin",
  created_at: "2026-12-11T00:00:00Z",
  updated_at: "2026-12-11T00:00:00Z",
  suppliers: [
    row({ id: "qenqs_a", supplier_partner_id: "p_a", status: "quoted", quote_id: "q_a" }),
    row({ id: "qenqs_b", supplier_partner_id: "p_b", status: "invited" }),
  ],
  ...over,
})

const summary = (id: string, partner_id: string): QuoteSummary => ({
  id,
  partner_id,
  supplier_name: null,
  status: "active",
  currency_code: "inr",
  quoted_subtotal: 100,
  quoted_freight: 10,
  quoted_landed_total: 110,
  tax: null,
  gross_total: null,
  expires_at: null,
  accepted_cart_id: null,
  payment: null,
  lines: [],
  extras: [],
  accepted_extras: null,
  addressed_to: "producer",
  sent_to_name: null,
  sent_to_email: null,
  email_sent_at: null,
  viewed_at: null,
})

describe("enquiryRoleFor", () => {
  it("names the buyer, a supplier, or nobody", () => {
    expect(enquiryRoleFor(enquiry(), "p_buyer")).toBe("buyer")
    expect(enquiryRoleFor(enquiry(), "p_a")).toBe("supplier")
    expect(enquiryRoleFor(enquiry(), "p_stranger")).toBeNull()
    expect(enquiryRoleFor(enquiry(), null)).toBeNull()
    expect(enquiryRoleFor(enquiry(), "")).toBeNull()
  })
})

describe("supplier set", () => {
  it("normalises ids: trims, de-dupes, drops empties", () => {
    expect(normaliseSupplierIds([" p_a", "p_a", "", "p_b"])).toEqual(["p_a", "p_b"])
  })

  it("refuses the buyer as its own supplier", () => {
    expect(supplierSetProblem("p_buyer", ["p_a", "p_buyer"])).toMatch(/own enquiry/)
    expect(supplierSetProblem("p_buyer", ["p_a"])).toBeNull()
  })

  it("invites new ids and removes ONLY invited rows with no quote", () => {
    const existing = [
      row({ id: "r_inv", supplier_partner_id: "p_inv", status: "invited" }),
      row({ id: "r_quoted", supplier_partner_id: "p_quoted", status: "quoted", quote_id: "q1" }),
      row({ id: "r_declined", supplier_partner_id: "p_declined", status: "declined" }),
      row({ id: "r_keep", supplier_partner_id: "p_keep", status: "invited" }),
    ]
    const plan = planSupplierSet(existing, ["p_keep", "p_new", "p_new"])
    expect(plan.create).toEqual(["p_new"])
    expect(plan.remove).toEqual(["r_inv"])
    expect(plan.keep.sort()).toEqual(["r_declined", "r_keep", "r_quoted"])
  })

  it("never removes an invited row that somehow carries a quote", () => {
    const plan = planSupplierSet([row({ id: "r", status: "invited", quote_id: "q" })], ["p_other"])
    expect(plan.remove).toEqual([])
  })
})

describe("supplier actions", () => {
  it("quoting needs an open enquiry and an invited/quoted row", () => {
    expect(supplierQuoteProblem({ status: "open" }, { status: "invited" })).toBeNull()
    expect(supplierQuoteProblem({ status: "open" }, { status: "quoted" })).toBeNull()
    expect(supplierQuoteProblem({ status: "closed" }, { status: "invited" })).toMatch(/no longer open/)
    expect(supplierQuoteProblem({ status: "open" }, { status: "declined" })).toMatch(/declined/)
    expect(supplierQuoteProblem({ status: "open" }, null)).toBe("not_found")
  })

  it("declining only while invited", () => {
    expect(supplierDeclineProblem({ status: "open" }, { status: "invited" })).toBeNull()
    expect(supplierDeclineProblem({ status: "open" }, { status: "quoted" })).toMatch(/already quoted/)
    expect(supplierDeclineProblem({ status: "open" }, { status: "declined" })).toMatch(/already declined/)
    expect(supplierDeclineProblem(null, { status: "invited" })).toBe("not_found")
  })
})

describe("enquiryAcceptProblem", () => {
  const e = { id: "qenq_1", buyer_partner_id: "p_buyer", status: "open" as const }
  const q = { enquiry_id: "qenq_1", buyer_partner_id: "p_buyer", status: "active" }

  it("lets the buyer accept a quote made for them on this enquiry", () => {
    expect(enquiryAcceptProblem(e, q, "p_buyer")).toBeNull()
  })

  it("is not_found for every ownership miss", () => {
    expect(enquiryAcceptProblem(e, q, "p_a")).toBe("not_found")
    expect(enquiryAcceptProblem(e, { ...q, enquiry_id: "qenq_other" }, "p_buyer")).toBe("not_found")
    expect(enquiryAcceptProblem(e, { ...q, buyer_partner_id: "p_x" }, "p_buyer")).toBe("not_found")
    expect(enquiryAcceptProblem(e, { ...q, status: "draft" }, "p_buyer")).toBe("not_found")
    expect(enquiryAcceptProblem(null, q, "p_buyer")).toBe("not_found")
    expect(enquiryAcceptProblem(e, null, "p_buyer")).toBe("not_found")
  })

  it("refuses a cancelled enquiry", () => {
    expect(enquiryAcceptProblem({ ...e, status: "cancelled" }, q, "p_buyer")).toMatch(/cancelled/)
  })
})

describe("shapeEnquiry — visibility", () => {
  const partners = new Map([
    ["p_buyer", { id: "p_buyer", name: "Producer", handle: "producer" }],
    ["p_a", { id: "p_a", name: "Supplier A", handle: "a" }],
    ["p_b", { id: "p_b", name: "Supplier B", handle: "b" }],
  ])
  const quotes = [summary("q_a", "p_a"), summary("q_b", "p_b")]

  it("buyer and admin see every supplier and quote", () => {
    for (const audience of ["buyer", "admin"] as const) {
      const v = shapeEnquiry(enquiry(), { audience, viewerPartnerId: "p_buyer", partners, quotes })
      expect(v.suppliers.map((s) => s.supplier_partner_id).sort()).toEqual(["p_a", "p_b"])
      expect(v.quotes.map((q) => q.id).sort()).toEqual(["q_a", "q_b"])
      expect(v.buyer_partner?.name).toBe("Producer")
    }
  })

  it("a supplier sees ONLY its own row and its own quote", () => {
    const v = shapeEnquiry(enquiry(), { audience: "supplier", viewerPartnerId: "p_a", partners, quotes })
    expect(v.suppliers).toHaveLength(1)
    expect(v.suppliers[0].supplier_partner_id).toBe("p_a")
    expect(v.quotes.map((q) => q.id)).toEqual(["q_a"])
    expect(JSON.stringify(v)).not.toContain("\"p_b\"")
    expect(JSON.stringify(v)).not.toContain("Supplier B")
  })

  it("a supplier with no quote yet sees no quotes, even if handed some", () => {
    const v = shapeEnquiry(enquiry(), { audience: "supplier", viewerPartnerId: "p_b", partners, quotes })
    expect(v.suppliers.map((s) => s.supplier_partner_id)).toEqual(["p_b"])
    expect(v.quotes).toEqual([])
  })

  it("a supplier sees who the goods are for and where they ship", () => {
    const v = shapeEnquiry(
      enquiry({ for_customer_name: "Meera", ship_to_city: "Bengaluru", ship_to_postal_code: "560001" }),
      { audience: "supplier", viewerPartnerId: "p_a", partners, quotes }
    )
    expect(v.for_customer_name).toBe("Meera")
    expect(v.ship_to_city).toBe("Bengaluru")
    expect(v.ship_to_postal_code).toBe("560001")
  })

  it("an enquiry without an end customer says null, not undefined", () => {
    const v = shapeEnquiry(enquiry(), { audience: "supplier", viewerPartnerId: "p_a", partners, quotes })
    expect(v.for_customer_name).toBeNull()
    expect(v.ship_to_city).toBeNull()
  })

  it("a supplier with no viewer id sees nothing", () => {
    const v = shapeEnquiry(enquiry(), { audience: "supplier", viewerPartnerId: null, partners, quotes })
    expect(v.suppliers).toEqual([])
    expect(v.quotes).toEqual([])
  })
})

describe("shapeQuoteSummary", () => {
  it("keeps money as stored, sorts lines, and titles them product · variant", () => {
    const s = shapeQuoteSummary(
      {
        id: "q1",
        partner_id: "p_a",
        currency_code: "inr",
        quoted_subtotal: "1200",
        quoted_freight: null,
        quoted_landed_total: 1350.5,
        tax: null,
        gross_total: null,
        expires_at: "2026-12-25T00:00:00.000Z",
        accepted_cart_id: null,
        lines: [
          { variant_id: "v2", quantity: 2, position: 1, quoted_unit_amount: 100, quoted_subtotal: 200 },
          { variant_id: "v1", quantity: 5, position: 0, quoted_unit_amount: "200", quoted_subtotal: 1000 },
        ],
      },
      {
        status: "active",
        supplierName: "Supplier A",
        variants: new Map([
          ["v1", { product_title: "Pashmina", variant_title: "Natural", thumbnail: "t.jpg", product_id: "prod_1" }],
          ["v2", { product_title: "Stole", variant_title: "Default variant", thumbnail: null, product_id: "prod_2" }],
        ]),
      }
    )
    expect(s.quoted_subtotal).toBe(1200)
    expect(s.quoted_freight).toBeNull()
    expect(s.quoted_landed_total).toBe(1350.5)
    expect(s.lines.map((l) => l.title)).toEqual(["Pashmina · Natural", "Stole"])
    expect(s.lines[0]).toMatchObject({ product_id: "prod_1", thumbnail: "t.jpg", quantity: 5, quoted_unit_amount: 200 })
    expect(s.supplier_name).toBe("Supplier A")
  })

  it("titles fall back sensibly", () => {
    expect(quoteLineTitle(null, null)).toBe("Item")
    expect(quoteLineTitle("Shawl", "Shawl")).toBe("Shawl")
    expect(quoteLineTitle(null, "Red")).toBe("Red")
  })
})

describe("pickPartnerContact", () => {
  it("prefers the owner, lower-cases the email, and names the person", () => {
    expect(
      pickPartnerContact({
        admins: [
          { email: "Ops@X.com", role: "admin", first_name: "Ops" },
          { email: "Owner@X.com", role: "owner", first_name: "Asha", last_name: "K" },
        ],
      })
    ).toEqual({ email: "owner@x.com", name: "Asha K" })
  })

  it("falls back to any admin with an email, else null", () => {
    expect(pickPartnerContact({ admins: [{ email: "", role: "owner" }, { email: "a@x.com", role: "admin" }] }).email).toBe("a@x.com")
    expect(pickPartnerContact({ admins: [] })).toEqual({ email: null, name: null })
    expect(pickPartnerContact(null)).toEqual({ email: null, name: null })
  })
})

// #2858 founder decision (2026-12-15): show GST on the quote.
import { quoteTaxAndGross } from "../enquiry"

describe("quoteTaxAndGross", () => {
  it("adds GST on top when prices exclude it (₹1,57,800 + ₹7,890 = ₹1,65,690)", () => {
    const r = quoteTaxAndGross({
      quoted_landed_total: 157800,
      quoted_tax_total: 7890,
      quoted_tax_inclusive: false,
      quoted_tax_status: "calculated",
    })
    expect(r.gross_total).toBe(165690)
    expect(r.tax).toEqual({ status: "calculated", total: 7890, inclusive: false })
  })

  it("never adds GST twice when prices already include it (prod: ₹70,100 incl ₹3,338.10)", () => {
    const r = quoteTaxAndGross({
      quoted_landed_total: 70100,
      quoted_tax_total: 3338.1,
      quoted_tax_inclusive: true,
      quoted_tax_status: "calculated",
    })
    expect(r.gross_total).toBe(70100)
    expect(r.tax?.inclusive).toBe(true)
  })

  it("an export is zero GST, total = landed", () => {
    const r = quoteTaxAndGross({ quoted_landed_total: 314.77, quoted_tax_total: null, quoted_tax_status: "zero_rated_export" })
    expect(r.gross_total).toBe(314.77)
    expect(r.tax?.total).toBe(0)
  })

  it("unknown or never-worked-out tax gives NO total: we never guess a rate", () => {
    expect(quoteTaxAndGross({ quoted_landed_total: 1000, quoted_tax_status: "unknown" }).gross_total).toBeNull()
    expect(quoteTaxAndGross({ quoted_landed_total: 1000 })).toEqual({ tax: null, gross_total: null })
  })
})

describe("enquiry quote addressing — producer or the producer's customer", () => {
  const producer = { email: "owner@silayou.test", name: "Saransh Sharma", company: "sila.you" }
  const forMeera = enquiry({
    for_customer_name: "Meera",
    for_customer_email: " Meera@Example.com ",
    ship_to_city: "Bengaluru",
    ship_to_postal_code: "560001",
  })

  it("no customer email: the quote goes to the producer, exactly as before", () => {
    const a = enquiryQuoteAddressing(enquiry({ for_customer_name: "Meera" }), producer, {
      recipient_company: "sila.you",
    })
    expect(a).toEqual({
      addressed_to: "producer",
      buyer_email: "owner@silayou.test",
      recipient_name: "Saransh Sharma",
      recipient_company: "sila.you",
      destination_city: null,
      destination_postal_code: null,
      buyer_partner_id: "p_buyer",
    })
    expect(enquiryQuotesGoTo(enquiry())).toBe("producer")
    expect(enquiryQuotesGoTo(enquiry({ for_customer_email: "  " }))).toBe("producer")
  })

  it("the producer flow still lets the supplier type a different buyer email", () => {
    const a = enquiryQuoteAddressing(enquiry(), producer, { buyer_email: "buyer@else.test" })
    expect(a.buyer_email).toBe("buyer@else.test")
    expect(a.buyer_partner_id).toBe("p_buyer")
  })

  it("with a customer email: the quote goes to HER and is not the producer's purchase", () => {
    const a = enquiryQuoteAddressing(forMeera, producer, {})
    expect(a.addressed_to).toBe("customer")
    expect(a.buyer_email).toBe("meera@example.com")
    expect(a.recipient_name).toBe("Meera")
    expect(a.recipient_company).toBeNull()
    expect(a.buyer_partner_id).toBeNull()
    expect(a.destination_city).toBe("Bengaluru")
    expect(a.destination_postal_code).toBe("560001")
  })

  it("the supplier cannot redirect a customer quote to another email", () => {
    const a = enquiryQuoteAddressing(forMeera, producer, {
      buyer_email: "owner@silayou.test",
      recipient_name: "Saransh",
      recipient_company: "",
    })
    expect(a.buyer_email).toBe("meera@example.com")
    expect(a.recipient_name).toBe("Meera")
    expect(a.recipient_company).toBeNull()
  })

  it("a city/postcode the supplier sent wins over the request's ship-to", () => {
    const a = enquiryQuoteAddressing(forMeera, producer, {
      destination_city: "Mysuru",
      destination_postal_code: "570001",
    })
    expect(a.destination_city).toBe("Mysuru")
    expect(a.destination_postal_code).toBe("570001")
  })

  it("reads a minted quote back: customer-addressed = enquiry_id without buyer_partner_id", () => {
    expect(quoteAddressedTo({ enquiry_id: "qenq_1", buyer_partner_id: null })).toBe("customer")
    expect(quoteAddressedTo({ enquiry_id: "qenq_1", buyer_partner_id: "p_buyer" })).toBe("producer")
    expect(quoteAddressedTo({ enquiry_id: null, buyer_partner_id: null })).toBe("producer")
  })

  it("the producer cannot accept a customer-addressed quote through the enquiry", () => {
    const e = { id: "qenq_1", buyer_partner_id: "p_buyer", status: "open" as const }
    const q = { enquiry_id: "qenq_1", buyer_partner_id: null, status: "active" }
    const problem = enquiryAcceptProblem(e, q, "p_buyer")
    expect(problem).not.toBeNull()
    expect(problem).not.toBe("not_found")
    expect(problem).toMatch(/customer/i)
    // A stranger still learns nothing.
    expect(enquiryAcceptProblem(e, q, "p_a")).toBe("not_found")
    // Another enquiry's customer quote is not found.
    expect(enquiryAcceptProblem(e, { ...q, enquiry_id: "qenq_other" }, "p_buyer")).toBe("not_found")
  })

  it("the quote summary says who it went to and whether she opened it", () => {
    const s = shapeQuoteSummary(
      {
        id: "q_1",
        partner_id: "p_a",
        currency_code: "inr",
        enquiry_id: "qenq_1",
        buyer_partner_id: null,
        recipient_name: "Meera",
        email_sent_to: "meera@example.com",
        email_sent_at: "2026-12-21T10:00:00Z",
        viewed_at: "2026-12-21T11:00:00Z",
        lines: [],
      },
      { status: "active", supplierName: "Example Pashmina", variants: new Map() }
    )
    expect(s.addressed_to).toBe("customer")
    expect(s.sent_to_name).toBe("Meera")
    expect(s.sent_to_email).toBe("meera@example.com")
    expect(s.viewed_at).toBe("2026-12-21T11:00:00.000Z")
  })

  it("an enquiry view says where its quotes go and carries the new contact fields", () => {
    const v = shapeEnquiry(
      enquiry({ for_customer_email: "meera@example.com", for_customer_phone: "98450", ship_to_address_1: "12 MG Road" }),
      { audience: "buyer", viewerPartnerId: "p_buyer", partners: new Map(), quotes: [] }
    )
    expect(v.quotes_go_to).toBe("customer")
    expect(v.for_customer_email).toBe("meera@example.com")
    expect(v.for_customer_phone).toBe("98450")
    expect(v.ship_to_address_1).toBe("12 MG Road")
    expect(shapeEnquiry(enquiry(), { audience: "buyer", partners: new Map(), quotes: [] }).quotes_go_to).toBe("producer")
  })
})
