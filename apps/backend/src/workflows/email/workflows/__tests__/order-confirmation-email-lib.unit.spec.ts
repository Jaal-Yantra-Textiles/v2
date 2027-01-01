import {
  confirmationDelivery,
  confirmationLines,
  cancellationRefund,
  confirmationPayment,
  confirmationTotals,
  paymentMethodWords,
  orderEmailBasics,
  readAmount,
} from "../order-confirmation-email-lib"

// Shape of order #5019 as prod returned it on 2026-11-22 (trimmed).
const order5019 = {
  currency_code: "inr",
  total: 1.05,
  item_subtotal: 1,
  tax_total: 0.05,
  shipping_total: 0,
  discount_total: 0,
  summary: { paid_total: 1.05 },
  items: [
    {
      title: "Unlined & Unhurried Kurta",
      thumbnail: "https://automatic.jaalyantra.com/k.webp",
      unit_price: 1,
      quantity: 1,
      subtotal: 1,
      metadata: { design_id: "01FAKE01600000000000000160" },
    },
  ],
  shipping_address: { country_code: "in" },
  shipping_methods: [],
  payment_collections: [
    {
      captured_amount: 1.05,
      authorized_amount: 1.05,
      payments: [{ provider_id: "pp_payu_payu", data: { mode: "UPI" } }],
    },
  ],
}

describe("order confirmation details (#2578)", () => {
  it("lists each piece with price; drops a line with no readable price", () => {
    const lines = confirmationLines(
      [...order5019.items, { title: "No price", unit_price: null, quantity: 1 }],
      "inr"
    )
    expect(lines).toEqual([
      expect.objectContaining({ title: "Unlined & Unhurried Kurta", quantity: 1, unit_price: "₹1.00", line_total: "₹1.00" }),
    ])
  })

  it("hides a 'Default' variant title and keeps a real one", () => {
    const [a, b] = confirmationLines(
      [
        { title: "Robe", variant_title: "Default", unit_price: 10, quantity: 1 },
        { title: "Robe", variant_title: "M / Indigo", unit_price: 10, quantity: 2 },
      ],
      "inr"
    )
    expect(a.variant).toBeNull()
    expect(b.variant).toBe("M / Indigo")
    expect(b.line_total).toBe("₹20.00")
  })

  it("shows only the totals rows that are real, non-zero amounts", () => {
    expect(confirmationTotals(order5019)).toEqual({
      subtotal: "₹1.00",
      shipping_total: null,
      tax_total: "₹0.05",
      discount_total: null,
    })
  })

  it("says what was paid and how — the live UPI order", () => {
    expect(confirmationPayment(order5019)).toEqual({
      paid: "₹1.05",
      method: "UPI via PayU",
      balance_due: null,
      paid_in_full: true,
    })
  })

  it("shows the balance still due on a deposit order", () => {
    const deposit = {
      ...order5019,
      total: 10000,
      summary: { paid_total: 3000 },
      payment_collections: [{ captured_amount: 3000, payments: [{ provider_id: "pp_system_default" }] }],
    }
    expect(confirmationPayment(deposit)).toMatchObject({
      paid: "₹3,000.00",
      method: "bank transfer",
      balance_due: "₹7,000.00",
      paid_in_full: false,
    })
  })

  it("counts an authorised-not-yet-captured payment as paid (storefront checkout)", () => {
    const authorised = {
      ...order5019,
      summary: { paid_total: 0 },
      payment_collections: [{ captured_amount: 0, authorized_amount: 1.05, payments: [{ provider_id: "pp_stripe_stripe" }] }],
    }
    expect(confirmationPayment(authorised)).toMatchObject({ paid: "₹1.05", method: "card via Stripe", paid_in_full: true })
  })

  /**
   * #5021 (Nikhil, 2026-11-26): a COD order, cancelled. The cash provider
   * AUTHORIZES at checkout though nobody paid, and the email said
   * "₹42,000 to be refunded to your bank transfer".
   */
  it("🔴 an unpaid cash/COD authorization is not money paid", () => {
    const cod = {
      ...order5019,
      total: 42000,
      summary: { paid_total: 0 },
      payment_collections: [
        { captured_amount: 0, authorized_amount: 42000, payments: [{ provider_id: "pp_system_default" }] },
      ],
    }
    expect(confirmationPayment(cod)).toMatchObject({
      paid: null,
      method: "cash on delivery",
      balance_due: "₹42,000.00",
      paid_in_full: false,
    })
    expect(cancellationRefund(cod)).toBeNull()
  })

  it("a cancellation refunds only what was captured, less refunds already made", () => {
    const hold = {
      ...order5019,
      payment_collections: [{ captured_amount: 0, authorized_amount: 500, payments: [{ provider_id: "pp_stripe_stripe" }] }],
    }
    expect(cancellationRefund(hold)).toBeNull() // a card hold is released, not refunded
    const paid = {
      ...order5019,
      currency_code: "aud",
      payment_collections: [{ captured_amount: 195, refunded_amount: 90, payments: [{ provider_id: "pp_stripe_stripe" }] }],
    }
    expect(cancellationRefund(paid)).toMatch(/105/)
  })

  it("never invents a payment: nothing held → no paid row, the whole total due", () => {
    const unpaid = { ...order5019, summary: {}, payment_collections: [] }
    expect(confirmationPayment(unpaid)).toEqual({
      paid: null,
      method: null,
      balance_due: "₹1.05",
      paid_in_full: false,
    })
  })

  it("names PayU methods in buyer words", () => {
    expect(paymentMethodWords({ provider_id: "pp_payu_payu", data: { mode: "NB" } })).toBe("net banking via PayU")
    expect(paymentMethodWords({ provider_id: "pp_payu_payu", data: {} })).toBe("PayU")
    expect(paymentMethodWords(null)).toBeNull()
  })

  it("delivery: a design-only order is made to order; a bare country is not an address", () => {
    expect(confirmationDelivery(order5019)).toEqual({ method: null, address_lines: [], made_to_order: true, pickup: null })
  })

  it("delivery: shipping method and a full address as lines", () => {
    const shipped = {
      items: [{ title: "Scarf", metadata: {} }],
      shipping_methods: [{ name: "Standard shipping" }],
      shipping_address: {
        first_name: "Asha",
        last_name: "Rao",
        address_1: "12 MG Road",
        city: "Bengaluru",
        province: "KA",
        postal_code: "560001",
        country_code: "in",
      },
    }
    expect(confirmationDelivery(shipped)).toEqual({
      method: "Standard shipping",
      address_lines: ["Asha Rao", "12 MG Road", "Bengaluru, KA, 560001", "IN"],
      made_to_order: false,
      pickup: null,
    })
  })

  it("readAmount never turns null into 0", () => {
    expect(readAmount(null)).toBeNull()
    expect(readAmount(undefined)).toBeNull()
    expect(readAmount("")).toBeNull()
    expect(readAmount(0)).toBe(0)
    expect(readAmount({ value: "1.05" })).toBe(1.05)
  })

  it("🔴 the cancel email's flat fields are never blank (#5019 went out as 'Hi ,' / 'Order #')", () => {
    const v = orderEmailBasics({ ...order5019, id: "order_1", display_id: 5019, email: "exampleperson@gmail.com" })
    expect(v.customer_first_name).toBe("exampleperson")
    expect(v.order_display_id).toBe("#5019")
    expect(v.order_total).toBe("₹1.05")
    expect(v.item_count).toBe("1")
    expect(v.payment.paid).toBe("₹1.05")
    expect(v.items).toHaveLength(1)
  })

  it("orderEmailBasics leaves an unreadable total blank rather than ₹0.00", () => {
    expect(orderEmailBasics({ total: null, items: [] }).order_total).toBe("")
  })
})
