import { valueInventoryOrderByReceipts } from "../../../../workflows/payment_submissions/lib/inventory-order-value"
import { orderAdvancePercent, orderBillableLimit, orderBillableOffer } from "../payment-terms"

/**
 * #2315 — the one owner of "when may a supplier be paid". The dangerous
 * direction is an absent or garbled percent turning into "pay it all now", so
 * those cases are pinned to 0.
 */
describe("orderAdvancePercent", () => {
  it("is 0 for a pay-on-receipt order, whatever percent it carries", () => {
    expect(orderAdvancePercent({ payment_terms: "on_receipt", advance_percent: 100 })).toBe(0)
  })

  it("is 0 for an advance order with no percent — never a default of 100", () => {
    expect(orderAdvancePercent({ payment_terms: "advance" })).toBe(0)
    expect(orderAdvancePercent({ payment_terms: "advance", advance_percent: null })).toBe(0)
    expect(orderAdvancePercent({ payment_terms: "advance", advance_percent: "" })).toBe(0)
    expect(orderAdvancePercent({ payment_terms: "advance", advance_percent: "abc" })).toBe(0)
  })

  it("clamps to 0–100", () => {
    expect(orderAdvancePercent({ payment_terms: "advance", advance_percent: 150 })).toBe(100)
    expect(orderAdvancePercent({ payment_terms: "advance", advance_percent: -5 })).toBe(0)
    expect(orderAdvancePercent({ payment_terms: "advance", advance_percent: "30" })).toBe(30)
  })
})

const got = (total: number, received_quantity = 1, fully_received = false) => ({
  received_quantity,
  total,
  fully_received,
  has_receipt: received_quantity !== 0,
  ordered_value: 0,
  received_of_ordered: total,
})
const NONE = got(0, 0)

describe("orderBillableLimit", () => {
  it("is 0 before receipt on a pay-on-receipt order", () => {
    expect(orderBillableLimit({ total_price: 8095.2 }, NONE)).toEqual({
      limit: 0,
      basis: "awaiting_receipt",
      advance_percent: 0,
    })
  })

  it("is the advance share before receipt, rounded to the paisa", () => {
    expect(
      orderBillableLimit({ total_price: 8095.2, payment_terms: "advance", advance_percent: 33 }, NONE)
    ).toEqual({ limit: 2671.42, basis: "advance", advance_percent: 33 })
  })

  it("leaves a sample order at its ceiling while no receipt is recorded", () => {
    expect(orderBillableLimit({ total_price: 1300, is_sample: true }, NONE).limit).toBe(1300)
  })
})

/** Founder, 2026-12-29 (#1712): at most the value of the goods received. */
describe("orderBillableLimit — goods received (#1712)", () => {
  // devnathloom's live order: ₹88,885 ordered, ₹25,620 arrived.
  const order = { total_price: 88885, payment_terms: "on_receipt" }

  it("is what arrived, not what was ordered", () => {
    expect(orderBillableLimit(order, got(25620, 69.3))).toEqual({
      limit: 25620,
      basis: "received",
      advance_percent: 0,
    })
  })

  it("is the agreed total once everything arrived, even where line prices add to less", () => {
    expect(orderBillableLimit({ total_price: 1000 }, got(990, 5, true)).limit).toBe(1000)
  })

  it("never lifts the limit above the agreed total", () => {
    expect(orderBillableLimit({ total_price: 63375.75 }, got(64274, 9, true)).limit).toBe(63375.75)
    expect(orderBillableLimit({ total_price: 63375.75 }, got(64274, 9, false)).limit).toBe(63375.75)
  })

  it("adds the same share of tax and shipping as of the goods to a part delivery", () => {
    const charges = [{ type: "tax", amount: 200 }, { type: "shipping", amount: 100 }]
    expect(orderBillableLimit({ total_price: 10000, charges }, got(4000)).limit).toBe(4120)
  })

  it("does not take a short-settlement adjustment off twice", () => {
    // ₹10,000 ordered, ₹9,171 came, the missing ₹829 written off.
    const charges = [{ type: "adjustment", amount: 829 }]
    expect(orderBillableLimit({ total_price: 10000, charges }, got(9171)).limit).toBe(9171)
  })

  it("keeps an agreed advance when less than that has arrived, and never adds the two", () => {
    const advance = { total_price: 10000, payment_terms: "advance", advance_percent: 50 }
    expect(orderBillableLimit(advance, got(2000)).limit).toBe(5000)
    expect(orderBillableLimit(advance, got(7000)).limit).toBe(7000)
  })
})

/** Founder rulings on cards, 2026-12-29 (#1712), priced from real receipt rows. */
describe("samples, and tax and shipping on part deliveries (#1712)", () => {
  const line = (id: string, quantity: number, price: number | null, deltas: number[]) => ({
    id, quantity, price, line_fulfillments: deltas.map((quantity_delta) => ({ quantity_delta })),
  })
  const limitOf = (order: any, ...lines: any[]) =>
    orderBillableLimit(order, valueInventoryOrderByReceipts(lines)).limit
  const raises = (tax: number, shipping = 0) => [{ type: "tax", amount: tax }, { type: "shipping", amount: shipping }]

  it("a sample is billable in full until a receipt exists, then only what arrived", () => {
    const sample = { total_price: 9800, is_sample: true }
    expect(limitOf(sample, line("a", 3, 2000, []), line("b", 1, 3800, []))).toBe(9800)
    expect(limitOf(sample, line("a", 3, 2000, [1]), line("b", 1, 3800, [1]))).toBe(5800)
    expect(limitOf(sample, line("a", 3, 2000, [1, 2]), line("b", 1, 3800, [1]))).toBe(9800)
    // Corrected back to nothing: a receipt exists and it says nothing came.
    expect(limitOf(sample, line("a", 3, 2000, [1, -1]), line("b", 1, 3800, []))).toBe(0)
  })

  it("rounds nothing away: thirds of ₹0.10 tax still reach the agreed total", () => {
    const order = { total_price: 100, charges: raises(0.1) }
    const after = (n: number) => limitOf(order, line("a", 3, 33.33, Array(n).fill(1)))
    expect([1, 2, 3].map(after)).toEqual([33.36, 66.73, 100.1])
  })

  it("only ever rises as goods arrive, never passes the total, and ends exactly on it", () => {
    for (const [tax, shipping, price] of [[17.77, 0, 9.99], [1234.56, 0.01, 333.335], [0.01, 0.01, 0.07]]) {
      for (const pieces of [3, 7, 11]) {
        const total = Math.round(pieces * price * 100) / 100
        const order = { total_price: total, charges: raises(tax, shipping) }
        let billed = 0
        for (let n = 1; n <= pieces; n++) {
          const limit = limitOf(order, line("a", pieces, price, Array(n).fill(1)))
          expect(limit).toBeGreaterThanOrEqual(billed)
          billed = Math.round((billed + Math.round((limit - billed) * 100) / 100) * 100) / 100
        }
        expect(billed).toBe(Math.round((total + tax + shipping) * 100) / 100)
      }
    }
  })

  it("the share is by value, and extra units of one cloth do not raise it", () => {
    const order = { total_price: 1000, charges: raises(100) }
    // Half the metres, a tenth of the money.
    expect(limitOf(order, line("a", 10, 10, [10]), line("b", 10, 90, []))).toBe(110)
    // Two extra metres are goods worth ₹20; the tax stays a tenth.
    expect(limitOf(order, line("a", 10, 10, [12]), line("b", 10, 90, []))).toBe(130)
  })

  it("a missing line with no price yet does not release all the tax", () => {
    const order = { total_price: 1000, charges: raises(100) }
    expect(limitOf(order, line("a", 10, 40, [10]), line("b", 10, null, []))).toBe(440)
  })

  it("an advance is a share of the whole total and is never added to what arrived", () => {
    const order = { total_price: 1000, charges: raises(100), payment_terms: "advance", advance_percent: 50 }
    expect(limitOf(order, line("a", 10, 100, []))).toBe(550)
    expect(limitOf(order, line("a", 10, 100, [4]))).toBe(550)
    expect(limitOf(order, line("a", 10, 100, [6]))).toBe(660)
  })
})

describe("orderBillableOffer", () => {
  it("never offers more than the guard allows, whatever has arrived or been claimed", () => {
    const charges = [{ type: "tax", amount: 50 }, { type: "discount", amount: 333.33 }]
    for (const terms of [{}, { payment_terms: "advance", advance_percent: 37 }, { is_sample: true }]) {
      for (const received of [NONE, got(333.335), got(999.99), got(1200, 3, true)]) {
        for (const claimed of [0, 0.01, 370, 1000, 5000]) {
          const { amount, limit } = orderBillableOffer({ total_price: 1000, charges, ...terms }, received, claimed)
          expect(amount).toBeGreaterThanOrEqual(0)
          if (amount > 0) expect(amount + claimed).toBeLessThanOrEqual(limit.limit + 0.005)
        }
      }
    }
  })

  it("offers the goods not yet claimed", () => {
    expect(orderBillableOffer({ total_price: 10000 }, got(4000), 1500)).toMatchObject({ amount: 2500, left: 2500 })
  })
})
