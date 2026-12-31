import { describe, expect, it } from "vitest"

import type { EnquiryQuote } from "../../../../hooks/api/partner-enquiries"
import {
  bestLandedQuote,
  canAcceptQuote,
  customerQuoteStatusLine,
  enquiryQuotesGoTo,
  enquiryShipTo,
  enquirySummaryLine,
  mySupplierRow,
  quoteCreatePathForEnquiry,
  quoteEffectiveStatus,
  requestedQuoteLines,
} from "../enquiry-helpers"

const NOW = Date.parse("2026-12-11T12:00:00Z")

const quote = (over: Partial<EnquiryQuote> = {}): EnquiryQuote => ({
  id: "pq_1",
  partner_id: "p_1",
  supplier_name: "Weaver",
  status: "active",
  currency_code: "inr",
  quoted_subtotal: 1000,
  quoted_freight: 100,
  quoted_landed_total: 1100,
  expires_at: null,
  accepted_cart_id: null,
  lines: [],
  ...over,
})

describe("quoteEffectiveStatus", () => {
  it("prefers the server's status_effective", () => {
    expect(quoteEffectiveStatus(quote({ status_effective: "expired" }), NOW)).toBe("expired")
  })
  it("reads an active quote past its expiry as expired, at the boundary too", () => {
    expect(quoteEffectiveStatus(quote({ expires_at: "2026-12-11T12:00:00Z" }), NOW)).toBe("expired")
    expect(quoteEffectiveStatus(quote({ expires_at: "2026-12-12T00:00:00Z" }), NOW)).toBe("active")
  })
  it("passes a non-active stored status through", () => {
    expect(quoteEffectiveStatus(quote({ status: "revoked" }), NOW)).toBe("revoked")
  })
})

describe("canAcceptQuote", () => {
  it("allows an active, unaccepted quote", () => {
    expect(canAcceptQuote(quote(), NOW)).toBe(true)
  })
  it("refuses one already accepted, expired or withdrawn", () => {
    expect(canAcceptQuote(quote({ accepted_cart_id: "cart_1" }), NOW)).toBe(false)
    expect(canAcceptQuote(quote({ expires_at: "2026-12-01T00:00:00Z" }), NOW)).toBe(false)
    expect(canAcceptQuote(quote({ status: "revoked" }), NOW)).toBe(false)
  })
})

describe("bestLandedQuote", () => {
  it("is none with no priced, standing quotes", () => {
    expect(bestLandedQuote(undefined, NOW)).toEqual({ kind: "none" })
    expect(bestLandedQuote([quote({ quoted_landed_total: null })], NOW)).toEqual({ kind: "none" })
    expect(bestLandedQuote([quote({ status: "revoked" })], NOW)).toEqual({ kind: "none" })
  })
  it("picks the lowest landed total, ignoring expired ones", () => {
    const best = bestLandedQuote(
      [
        quote({ id: "a", quoted_landed_total: 1500 }),
        quote({ id: "b", quoted_landed_total: 900 }),
        quote({ id: "c", quoted_landed_total: 100, expires_at: "2026-12-01T00:00:00Z" }),
      ],
      NOW
    )
    expect(best).toEqual({ kind: "best", amount: 900, currency_code: "inr", quote_id: "b" })
  })
  it("refuses to compare across currencies", () => {
    expect(
      bestLandedQuote([quote({ id: "a" }), quote({ id: "b", currency_code: "usd" })], NOW)
    ).toEqual({ kind: "mixed_currencies" })
  })
})

describe("mySupplierRow", () => {
  const rows = [
    { id: "r1", supplier_partner_id: "p_1", status: "invited" as const, quote_id: null },
    { id: "r2", supplier_partner_id: "p_2", status: "quoted" as const, quote_id: "pq_2" },
  ]
  it("returns the first row when no partner id is known (supplier reads carry only mine)", () => {
    expect(mySupplierRow({ suppliers: rows })?.id).toBe("r1")
  })
  it("matches by partner id when given", () => {
    expect(mySupplierRow({ suppliers: rows }, "p_2")?.id).toBe("r2")
    expect(mySupplierRow({ suppliers: rows }, "p_9")).toBeNull()
  })
  it("is null with no rows", () => {
    expect(mySupplierRow({ suppliers: [] })).toBeNull()
  })
})

describe("enquirySummaryLine / quoteCreatePathForEnquiry", () => {
  it("joins what is known, keeping a quantity of 0 out of nothing", () => {
    expect(enquirySummaryLine({ quantity: 5, destination_country_code: "au" })).toBe("Qty 5 · to AU")
    expect(enquirySummaryLine({ quantity: null, destination_country_code: null })).toBe("")
  })
  it("builds the quote form path with the enquiry preselected", () => {
    expect(quoteCreatePathForEnquiry("qenq_1")).toBe("/orders/quotes/create?enquiry_id=qenq_1")
  })
})

// #2858: show GST on the quote.
import { quoteGstLine } from "../enquiry-helpers"

describe("quoteGstLine", () => {
  const money = (n: number | null | undefined) => (n == null ? "—" : `₹${n}`)
  it("adds GST on top when prices exclude it", () => {
    expect(
      quoteGstLine({ tax: { status: "calculated", total: 7890, inclusive: false }, gross_total: 165690 }, money)
    ).toEqual({ label: "GST", value: "+ ₹7890", total: "₹165690" })
  })
  it("shows included GST without adding it again", () => {
    expect(
      quoteGstLine({ tax: { status: "calculated", total: 3338.1, inclusive: true }, gross_total: 70100 }, money)
    ).toEqual({ label: "GST (included)", value: "₹3338.1", total: "₹70100" })
  })
  it("never invents a total when the quote has no GST figure", () => {
    expect(quoteGstLine({ tax: null, gross_total: null }, money)).toEqual({
      label: "GST",
      value: "Added when you pay",
      total: null,
    })
    expect(quoteGstLine({}, money).total).toBeNull()
  })
})

describe("a quote addressed to the producer's customer", () => {
  it("has no Accept for the producer, even while it stands", () => {
    expect(canAcceptQuote(quote({ addressed_to: "customer" }), NOW)).toBe(false)
    expect(canAcceptQuote(quote({ addressed_to: "producer" }), NOW)).toBe(true)
    // An older backend without the field: unchanged.
    expect(canAcceptQuote(quote(), NOW)).toBe(true)
  })

  it("says who it went to and whether they opened or accepted it", () => {
    expect(customerQuoteStatusLine({ sent_to_name: "Meera", accepted_cart_id: null, viewed_at: null })).toBe(
      "Sent to Meera · not opened yet"
    )
    expect(
      customerQuoteStatusLine({ sent_to_name: "Meera", accepted_cart_id: null, viewed_at: "2026-12-21T10:00:00Z" })
    ).toBe("Sent to Meera · opened")
    expect(customerQuoteStatusLine({ sent_to_name: null, accepted_cart_id: "cart_1", viewed_at: null })).toBe(
      "Accepted by your customer"
    )
  })

  it("the request says where quotes go: server first, else the customer email", () => {
    expect(enquiryQuotesGoTo({ quotes_go_to: "customer", for_customer_email: null })).toBe("customer")
    expect(enquiryQuotesGoTo({ for_customer_email: "meera@example.com" })).toBe("customer")
    expect(enquiryQuotesGoTo({ for_customer_email: "  " })).toBe("producer")
    expect(enquiryQuotesGoTo({})).toBe("producer")
  })
})

describe("a buyer's request from the shop (#2984)", () => {
  const line = (over: object) => ({
    id: "l",
    product_id: "prod_1",
    variant_id: "var_1",
    title: "Shawl",
    variant_title: null,
    options: [],
    thumbnail: null,
    quantity: 5,
    note: null,
    ...over,
  })

  it("prices each variant once, adding up the same piece asked for twice", () => {
    expect(
      requestedQuoteLines({
        lines: [line({}), line({ id: "l2", quantity: 3 }), line({ id: "l3", variant_id: "var_2" }), line({ id: "l4", variant_id: null })],
      })
    ).toEqual([
      { product_id: "prod_1", variant_id: "var_1", quantity: 8 },
      { product_id: "prod_1", variant_id: "var_2", quantity: 5 },
    ])
    expect(requestedQuoteLines({})).toEqual([])
  })

  it("writes the address without gaps", () => {
    expect(
      enquiryShipTo({ ship_to_address_1: "12 Test Road", ship_to_address_2: " ", ship_to_city: "Mumbai", ship_to_province: null, destination_country_code: "in" })
    ).toBe("12 Test Road, Mumbai, IN")
  })
})
