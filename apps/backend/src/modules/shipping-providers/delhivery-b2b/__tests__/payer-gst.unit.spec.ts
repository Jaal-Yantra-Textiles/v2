import {
  billingHasPayerTaxId,
  decideCustomerPayerGst,
  decidePayerGst,
  resolveConsigneeGst,
} from "../payer-gst"

/**
 * #2949 / #3027 — a Delhivery B2B to-pay booking needs the paying consignee's
 * GSTIN under `gst_number`. Made-up GST numbers (valid shape only).
 */
const PARTNER_GST = "29ABCDE1234F1Z5"
const JYT_GST = "02ZZZZZ9999Z1Z9"

jest.mock("../../seller-tax-id", () => ({
  resolvePlatformTaxIdForCountry: jest.fn(async () => mockPlatformGst),
}))
let mockPlatformGst: string | undefined = JYT_GST

describe("billingHasPayerTaxId", () => {
  it("is true for a GST number or a PAN, false for nothing or junk", () => {
    expect(billingHasPayerTaxId({ gst_number: PARTNER_GST })).toBe(true)
    expect(billingHasPayerTaxId({ pan: "ABCDE1234F" })).toBe(true)
    expect(billingHasPayerTaxId({})).toBe(false)
    expect(billingHasPayerTaxId({ gst_number: "nope", gstin: PARTNER_GST })).toBe(false)
    expect(billingHasPayerTaxId(null)).toBe(false)
  })
})

describe("decidePayerGst", () => {
  it("uses the owning partner's own GST number", () => {
    expect(
      decidePayerGst({ ownerIds: ["p1"], partner: { name: "Weaver Co", tax_id: " 29abcde1234f1z5 " } })
    ).toEqual({ gst_number: PARTNER_GST, source: "partner", payer: "Weaver Co" })
  })

  it("never borrows JYT's GST number for a partner who has none", () => {
    const out = decidePayerGst({
      ownerIds: ["p1"],
      partner: { name: "Weaver Co", tax_id: null },
      platformGst: JYT_GST,
      locationName: "Weaver Bhuj",
    })
    expect(out.gst_number).toBeNull()
    expect((out as any).reason).toContain("Weaver Co has no GST number")
  })

  it("uses JYT's GST number for a location no partner owns", () => {
    expect(decidePayerGst({ ownerIds: [], platformGst: JYT_GST })).toEqual({
      gst_number: JYT_GST,
      source: "platform",
      payer: "JYT",
    })
  })

  it("gives a reason when our own GST number is not set", () => {
    const out = decidePayerGst({ ownerIds: [], platformGst: null })
    expect(out.gst_number).toBeNull()
    expect((out as any).reason).toContain("platform tax identities")
  })

  it("refuses to guess when several partners share the location", () => {
    const out = decidePayerGst({ ownerIds: ["p1", "p2"], platformGst: JYT_GST })
    expect(out.gst_number).toBeNull()
    expect((out as any).reason).toContain("more than one partner")
  })
})

describe("resolveConsigneeGst", () => {
  const containerWith = (links: any[], partners: any[]) =>
    ({
      resolve: () => ({
        graph: jest.fn(async ({ entity }: any) =>
          entity === "partners" ? { data: partners } : { data: links }
        ),
      }),
    }) as any

  beforeEach(() => {
    mockPlatformGst = JYT_GST
  })

  it("reads the partner who owns the destination", async () => {
    const out = await resolveConsigneeGst(
      containerWith([{ partner_id: "p1", stock_location_id: "sloc_1" }], [{ id: "p1", name: "Weaver Co", tax_id: PARTNER_GST }]),
      { id: "sloc_1", name: "Weaver Bhuj" }
    )
    expect(out).toMatchObject({ gst_number: PARTNER_GST, source: "partner" })
  })

  it("answers JYT's GST number for our own location", async () => {
    const out = await resolveConsigneeGst(containerWith([], []), { id: "sloc_ours", name: "Dharamshala" })
    expect(out).toMatchObject({ gst_number: JYT_GST, source: "platform" })
  })

  it("turns a failed read into a reason, not a guess", async () => {
    const container = { resolve: () => ({ graph: jest.fn().mockRejectedValue(new Error("db down")) }) } as any
    const out = await resolveConsigneeGst(container, { id: "sloc_1" })
    expect(out.gst_number).toBeNull()
    expect((out as any).reason).toContain("db down")
  })
})

describe("customer consignee (#2949, run sent straight to a buyer)", () => {
  const BUYER_GST = "07PQRST6789K1Z2"

  it("uses a business buyer's own GSTIN", () => {
    expect(
      decideCustomerPayerGst({ type: "business", gstin: BUYER_GST, company_name: "Acme Textiles" })
    ).toEqual({ gst_number: BUYER_GST, source: "customer", payer: "Acme Textiles" })
  })

  it("never uses JYT's GSTIN for a customer, even when it is set", () => {
    const noGst = decidePayerGst({
      ownerIds: [],
      platformGst: JYT_GST,
      customer: { type: "business", gstin: null, company_name: "Acme Textiles", order_label: "#5024" },
    })
    expect(noGst.gst_number).toBeNull()
    expect((noGst as any).reason).toContain("Acme Textiles on order #5024 is a business buyer with no valid GST number")

    const individual = decidePayerGst({
      ownerIds: [],
      platformGst: JYT_GST,
      customer: { type: "individual" },
    })
    expect(individual.gst_number).toBeNull()
    expect((individual as any).reason).toContain("individual")

    const withGst = decidePayerGst({
      ownerIds: [],
      platformGst: JYT_GST,
      customer: { type: "business", gstin: BUYER_GST },
    })
    expect(withGst).toEqual({ gst_number: BUYER_GST, source: "customer", payer: "the buyer" })
  })

  it("refuses a malformed buyer GSTIN instead of sending it", () => {
    expect(decideCustomerPayerGst({ type: "business", gstin: "junk" }).gst_number).toBeNull()
  })
})
