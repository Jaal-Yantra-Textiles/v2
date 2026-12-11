import { PartnerMintQuoteReq, PartnerMintQuoteShape } from "../validators"

/**
 * #2856 — `enquiry_id` on the partner mint. Without it the body must behave
 * exactly as before (buyer_email required); with it, buyer_email may be
 * omitted because it defaults from the producer partner.
 */
const body = (over: Record<string, unknown> = {}) => ({
  buyer_email: "buyer@example.com",
  lines: [{ variant_id: "variant_1", quantity: 10 }],
  destination_country_code: "in",
  currency_code: "inr",
  ...over,
})

describe("partner mint — enquiry_id", () => {
  it("still requires buyer_email when there is no enquiry", () => {
    const { buyer_email, ...rest } = body()
    void buyer_email
    const parsed = PartnerMintQuoteReq.safeParse(rest)
    expect(parsed.success).toBe(false)
  })

  it("accepts an enquiry quote without buyer_email", () => {
    const { buyer_email, ...rest } = body()
    void buyer_email
    const parsed = PartnerMintQuoteReq.safeParse({ ...rest, enquiry_id: "qenq_1" })
    expect(parsed.success).toBe(true)
  })

  it("passes enquiry_id through", () => {
    expect((PartnerMintQuoteReq.parse(body({ enquiry_id: "qenq_1" })) as any).enquiry_id).toBe("qenq_1")
  })

  it("does NOT add enquiry_id to the shared shape the admin twin and MCP vocabulary pin", () => {
    expect(Object.keys(PartnerMintQuoteShape.shape)).not.toContain("enquiry_id")
  })
})
