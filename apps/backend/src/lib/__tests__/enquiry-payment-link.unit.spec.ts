import { quotePaymentState, type QuoteSummary } from "../../modules/partner-quote/lib/enquiry"
import { orderInputFromQuoteCart, pickPayableQuote } from "../enquiry-payment-link"

const quote = (over: Partial<QuoteSummary> = {}): QuoteSummary => ({
  id: "q1",
  partner_id: "p1",
  supplier_name: "Kashmir Looms",
  status: "accepted",
  currency_code: "inr",
  quoted_subtotal: 157500,
  quoted_freight: 300,
  quoted_landed_total: 157800,
  tax: null,
  gross_total: null,
  expires_at: null,
  accepted_cart_id: "cart_1",
  payment: { via: "jyt_link", order_id: null, link_sent_at: null },
  lines: [],
  extras: [],
  accepted_extras: null,
  addressed_to: "producer",
  sent_to_name: null,
  sent_to_email: null,
  email_sent_at: null,
  viewed_at: null,
  ...over,
})

describe("quotePaymentState (#2856)", () => {
  it("is null until the quote is accepted", () => {
    expect(quotePaymentState({ acceptedCartId: null, supplierHasStorefront: false })).toBeNull()
  })

  it("a supplier with no shop is paid through a JYT link", () => {
    expect(quotePaymentState({ acceptedCartId: "c", supplierHasStorefront: false })).toEqual({
      via: "jyt_link",
      order_id: null,
      link_sent_at: null,
    })
  })

  it("a supplier with a shop is paid at their checkout", () => {
    expect(quotePaymentState({ acceptedCartId: "c", supplierHasStorefront: true })?.via).toBe("storefront")
  })

  it("reads the sent stamps off the cart", () => {
    const s = quotePaymentState({
      acceptedCartId: "c",
      supplierHasStorefront: false,
      cartMetadata: { payment_link_order_id: "order_1", payment_link_sent_at: "2026-12-11T10:00:00.000Z" },
    })
    expect(s).toEqual({ via: "jyt_link", order_id: "order_1", link_sent_at: "2026-12-11T10:00:00.000Z" })
  })
})

describe("pickPayableQuote (#2856)", () => {
  it("picks the one accepted quote", () => {
    const r = pickPayableQuote([quote({ id: "a", accepted_cart_id: null, payment: null }), quote({ id: "b" })])
    expect("quote" in r && r.quote.id).toBe("b")
  })

  it("refuses when nothing is accepted", () => {
    const r = pickPayableQuote([quote({ accepted_cart_id: null, payment: null })])
    expect("problem" in r).toBe(true)
  })

  it("refuses a supplier who has their own shop", () => {
    const r = pickPayableQuote([quote({ payment: { via: "storefront", order_id: null, link_sent_at: null } })])
    expect("problem" in r && r.problem).toMatch(/own shop/)
  })

  it("asks for a quote_id when two are accepted, and honours it", () => {
    const both = [quote({ id: "a" }), quote({ id: "b" })]
    expect("problem" in pickPayableQuote(both)).toBe(true)
    const r = pickPayableQuote(both, "a")
    expect("quote" in r && r.quote.id).toBe("a")
  })
})

describe("orderInputFromQuoteCart (#2856)", () => {
  const cart = {
    items: [
      {
        id: "li_1",
        title: "Pashmina shawl, natural",
        quantity: 5,
        unit_price: 31500,
        is_tax_inclusive: false,
        variant_id: "variant_1",
        thumbnail: null,
        metadata: { quote_line: 1 },
      },
    ],
    shipping_methods: [{ name: "Quoted freight", amount: 300, is_tax_inclusive: false, shipping_option_id: null, data: null }],
  }

  it("keeps the QUOTED price and pins tax-inclusivity, so the order is not re-priced", () => {
    const { items } = orderInputFromQuoteCart(cart)
    expect(items).toEqual([
      {
        title: "Pashmina shawl, natural",
        quantity: 5,
        unit_price: 31500,
        is_tax_inclusive: false,
        variant_id: "variant_1",
        metadata: { quote_line: 1, source_cart_line_item_id: "li_1" },
      },
    ])
  })

  it("carries the quoted freight as a shipping line", () => {
    const { shipping_methods } = orderInputFromQuoteCart(cart)
    expect(shipping_methods).toEqual([{ name: "Quoted freight", amount: 300, is_tax_inclusive: false, data: {} }])
  })
})
