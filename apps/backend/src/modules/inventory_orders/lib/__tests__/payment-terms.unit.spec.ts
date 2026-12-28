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

  it("leaves a sample order at its ceiling — samples post no receipts", () => {
    expect(orderBillableLimit({ total_price: 1300, is_sample: true }, NONE).limit).toBe(1300)
  })
})

/** Founder, 2026-12-29 (#1712): at most the value of the goods received. */
describe("orderBillableLimit — goods received (#1712)", () => {
  // hrhandloom's live order: ₹88,885 ordered, ₹25,620 arrived.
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

  it("adds recorded tax and shipping to a part delivery", () => {
    const charges = [{ type: "tax", amount: 200 }, { type: "shipping", amount: 100 }]
    expect(orderBillableLimit({ total_price: 10000, charges }, got(4000)).limit).toBe(4300)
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
