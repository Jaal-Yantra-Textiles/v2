import {
  PartnerMintQuoteReq,
  QuoteReadinessShape,
} from "../../../api/partners/quotes/validators"
import { PartnerAcceptEnquiryQuoteReq } from "../../../api/partners/enquiries/validators"
import { shapeQuoteSummary } from "../lib/enquiry"
import {
  basketPieces,
  buildQuoteExtraCartItems,
  freezeQuoteExtras,
  quoteExtraLineTitle,
  QuoteExtrasInput,
  readQuoteExtras,
  resolveQuoteExtraPicks,
} from "../lib/quote-extras"

/**
 * Optional extras on a partner quote: "her own colour" +500 a colour, "fibre
 * certificate" +500 for the order, "GI tag" +500 a stole.
 */

const OFFER = [
  { label: "Her own colour", amount: 500, per: "each" as const, each_label: "colour" },
  { label: "Fibre certificate", amount: 500, per: "order" as const },
  { label: "GI tag for the embroidery", amount: 500, per: "piece" as const, note: "per stole" },
]

const mintBody = (over: Record<string, unknown> = {}) => ({
  buyer_email: "buyer@example.com",
  lines: [{ variant_id: "variant_1", quantity: 10 }],
  destination_country_code: "in",
  currency_code: "inr",
  ...over,
})

describe("extras validator (mint body)", () => {
  it("accepts the three kinds", () => {
    const r = PartnerMintQuoteReq.safeParse(mintBody({ extras: OFFER }))
    expect(r.success).toBe(true)
    expect((r as any).data.extras).toHaveLength(3)
  })

  it('refuses per="each" without each_label', () => {
    const r = QuoteExtrasInput.safeParse([{ label: "Own colour", amount: 500, per: "each" }])
    expect(r.success).toBe(false)
    expect(JSON.stringify((r as any).error.issues)).toContain("each_label")
  })

  it("refuses more than 10", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => ({ label: `x${i}`, amount: 1, per: "order" }))
    expect(QuoteExtrasInput.safeParse(eleven).success).toBe(false)
    expect(QuoteExtrasInput.safeParse(eleven.slice(0, 10)).success).toBe(true)
  })

  it("refuses an amount of 0 or less", () => {
    expect(QuoteExtrasInput.safeParse([{ label: "x", amount: 0, per: "order" }]).success).toBe(false)
    expect(QuoteExtrasInput.safeParse([{ label: "x", amount: -5, per: "order" }]).success).toBe(false)
  })

  it("refuses an empty label and an unknown per", () => {
    expect(QuoteExtrasInput.safeParse([{ label: "", amount: 5, per: "order" }]).success).toBe(false)
    expect(QuoteExtrasInput.safeParse([{ label: "x", amount: 5, per: "kg" }]).success).toBe(false)
  })

  it("is NOT part of the readiness body (a dry run prices no extras)", () => {
    expect(Object.keys(QuoteReadinessShape.shape)).not.toContain("extras")
  })

  it("accept body takes picks with an optional whole count", () => {
    expect(
      PartnerAcceptEnquiryQuoteReq.safeParse({ extras: [{ id: "qx_1", count: 2 }, { id: "qx_2" }] }).success
    ).toBe(true)
    expect(PartnerAcceptEnquiryQuoteReq.safeParse({ extras: [{ id: "qx_1", count: 0 }] }).success).toBe(false)
    expect(PartnerAcceptEnquiryQuoteReq.safeParse({ extras: [{ id: "qx_1", count: 1.5 }] }).success).toBe(false)
  })
})

describe("freezeQuoteExtras", () => {
  it("assigns qx_ ids by position and ignores client ids", () => {
    const state = freezeQuoteExtras([{ ...OFFER[0], id: "evil" }, OFFER[1], OFFER[2]] as any)!
    expect(state.offered.map((x) => x.id)).toEqual(["qx_1", "qx_2", "qx_3"])
    expect(state.accepted).toBeNull()
    expect(state.offered[1].each_label).toBeNull()
    expect(state.offered[2].note).toBe("per stole")
  })

  it("is null for no extras", () => {
    expect(freezeQuoteExtras([])).toBeNull()
    expect(freezeQuoteExtras(null)).toBeNull()
  })
})

describe("resolveQuoteExtraPicks + buildQuoteExtraCartItems", () => {
  const extras = freezeQuoteExtras(OFFER as any)!
  const lines = [{ quantity: 6 }, { quantity: 4 }]

  it("order → 1, piece → basket pieces, each → count", () => {
    const accepted = resolveQuoteExtraPicks({
      extras,
      picks: [{ id: "qx_1", count: 2 }, { id: "qx_2" }, { id: "qx_3" }],
      pieces: basketPieces(lines),
    })
    expect(accepted.map((a) => [a.id, a.quantity, a.total])).toEqual([
      ["qx_1", 2, 1000],
      ["qx_2", 1, 500],
      ["qx_3", 10, 5000],
    ])
    expect(accepted[0].count).toBe(2)
    expect(accepted[1].count).toBeNull()
  })

  it("each defaults to a count of 1", () => {
    const [a] = resolveQuoteExtraPicks({ extras, picks: [{ id: "qx_1" }], pieces: 10 })
    expect(a.quantity).toBe(1)
    expect(quoteExtraLineTitle(a)).toBe("Extra: Her own colour (1 colour)")
  })

  it("refuses an id the quote does not offer, naming it", () => {
    expect(() =>
      resolveQuoteExtraPicks({ extras, picks: [{ id: "qx_9" }], pieces: 1 })
    ).toThrow(/qx_9/)
  })

  it("refuses a duplicate pick", () => {
    expect(() =>
      resolveQuoteExtraPicks({ extras, picks: [{ id: "qx_2" }, { id: "qx_2" }], pieces: 1 })
    ).toThrow(/twice/)
  })

  it("no picks → nothing charged", () => {
    expect(resolveQuoteExtraPicks({ extras, picks: [], pieces: 10 })).toEqual([])
    expect(resolveQuoteExtraPicks({ extras, picks: null, pieces: 10 })).toEqual([])
  })

  it("builds variant-less custom lines that never require shipping", () => {
    const accepted = resolveQuoteExtraPicks({
      extras,
      picks: [{ id: "qx_1", count: 3 }, { id: "qx_3" }],
      pieces: 10,
    })
    const items = buildQuoteExtraCartItems({ quote_id: "pq_1", accepted, is_tax_inclusive: true })
    expect(items).toEqual([
      {
        title: "Extra: Her own colour (3 colours)",
        quantity: 3,
        unit_price: 500,
        is_custom_price: true,
        is_tax_inclusive: true,
        requires_shipping: false,
        metadata: { quote_extra_id: "qx_1", quote_id: "pq_1" },
      },
      {
        title: "Extra: GI tag for the embroidery",
        quantity: 10,
        unit_price: 500,
        is_custom_price: true,
        is_tax_inclusive: true,
        requires_shipping: false,
        metadata: { quote_extra_id: "qx_3", quote_id: "pq_1" },
      },
    ])
  })

  it("skips extras the cart already carries (idempotent re-run)", () => {
    const accepted = resolveQuoteExtraPicks({ extras, picks: [{ id: "qx_1" }, { id: "qx_2" }], pieces: 1 })
    const items = buildQuoteExtraCartItems({
      quote_id: "pq_1",
      accepted,
      is_tax_inclusive: false,
      existing_extra_ids: ["qx_1"],
    })
    expect(items.map((i) => i.metadata.quote_extra_id)).toEqual(["qx_2"])
  })

  it("readQuoteExtras tolerates junk", () => {
    expect(readQuoteExtras(null)).toEqual({ offered: [], accepted: null })
    expect(readQuoteExtras({ offered: [{ id: "x" }, "y"] })).toEqual({ offered: [], accepted: null })
  })
})

describe("shapeQuoteSummary carries extras", () => {
  const base = {
    id: "q1",
    partner_id: "p_a",
    currency_code: "inr",
    quoted_subtotal: 1000,
    quoted_freight: 0,
    quoted_landed_total: 1000,
    expires_at: null,
    accepted_cart_id: null,
    lines: [],
  }
  const opts = { status: "active", supplierName: "S", variants: new Map() }

  it("offered extras, with picks null before accept", () => {
    const s = shapeQuoteSummary({ ...base, extras: freezeQuoteExtras(OFFER as any) }, opts)
    expect(s.extras.map((x) => [x.id, x.label, x.per])).toEqual([
      ["qx_1", "Her own colour", "each"],
      ["qx_2", "Fibre certificate", "order"],
      ["qx_3", "GI tag for the embroidery", "piece"],
    ])
    expect(s.accepted_extras).toBeNull()
    // Extras never move the quoted totals.
    expect(s.quoted_landed_total).toBe(1000)
  })

  it("an old quote with no extras column reads as none", () => {
    const s = shapeQuoteSummary(base, opts)
    expect(s.extras).toEqual([])
    expect(s.accepted_extras).toBeNull()
  })

  it("shows the picks once accepted", () => {
    const offered = freezeQuoteExtras(OFFER as any)!
    const accepted = resolveQuoteExtraPicks({ extras: offered, picks: [{ id: "qx_2" }], pieces: 4 })
    const s = shapeQuoteSummary({ ...base, extras: { ...offered, accepted } }, opts)
    expect(s.accepted_extras).toEqual([expect.objectContaining({ id: "qx_2", total: 500 })])
  })
})
