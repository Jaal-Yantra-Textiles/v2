import { supplierPaymentRefusal } from "../supplier-payment-billable"

/** Founder, 2026-12-29 (#1712): the "submit payment" button follows the claim limit. */
describe("supplierPaymentRefusal", () => {
  const order = (received: number[], over: any = {}) => ({
    total_price: 1000,
    orderlines: [
      { id: "a", quantity: 10, price: 100, line_fulfillments: received.map((quantity_delta) => ({ quantity_delta })) },
    ],
    ...over,
  })
  const advance = { payment_terms: "advance", advance_percent: 30 }

  it("refuses before delivery when no advance was agreed", () => {
    expect(supplierPaymentRefusal(order([]), 1, 0)).toBe(
      "You can ask for at most 0 on this order now: the goods have not been received yet and no advance was agreed. This request is for 1."
    )
  })

  it("allows the agreed advance before delivery and names it above that", () => {
    expect(supplierPaymentRefusal(order([], advance), 300, 0)).toBeNull()
    expect(supplierPaymentRefusal(order([], advance), 300.01, 0)).toContain("at most 300 on this order now")
    expect(supplierPaymentRefusal(order([], advance), 100, 250)).toContain(
      "at most 50 on this order now: the goods have not been received yet and the agreed 30% advance is 300, and 250 has already been asked for or paid"
    )
  })

  it("allows what arrived, less what was already asked for", () => {
    expect(supplierPaymentRefusal(order([4]), 400, 0)).toBeNull()
    expect(supplierPaymentRefusal(order([4]), 401, 0)).toContain("the goods received so far allow 400 of 1000")
    expect(supplierPaymentRefusal(order([4]), 101, 300)).toContain("at most 100 on this order now")
    expect(supplierPaymentRefusal(order([10]), 1, 1000)).toContain("at most 0 on this order now: the order is worth 1000")
  })

  it("skips an order with no readable total, but never a producer's purchase", () => {
    expect(supplierPaymentRefusal(order([], { total_price: null }), 500, 0)).toBeNull()
    expect(supplierPaymentRefusal(order([], { total_price: null, buyer_partner_id: "p" }), 500, 0)).toContain("at most 0")
  })

  it("holds a producer's purchase to our quality check, advance or not", () => {
    const bought = { buyer_partner_id: "p", ...advance }
    expect(supplierPaymentRefusal(order([], bought), 1, 0)).toContain("have not been received yet")
    expect(supplierPaymentRefusal(order([10], bought), 1, 0)).toContain("quality check yet")
    expect(supplierPaymentRefusal(order([4], { ...bought, quality_checks: [{ result: "passed" }] }), 400, 0)).toBeNull()
  })
})
