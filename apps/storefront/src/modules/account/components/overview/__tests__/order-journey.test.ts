import { describe, expect, it, vi } from "vitest"

vi.mock("@lib/util/order-payment", () => ({ isCashOrder: (o: any) => o.cash === true }))

import { countOf, featuredOrder, joinWords, orderJourney, profileGaps } from "../order-journey"

const order = (over: Record<string, unknown> = {}) =>
  ({ id: "o1", status: "pending", created_at: "2026-12-01", payment_status: "captured", fulfillment_status: "not_fulfilled", fulfillments: [], ...over }) as any

describe("orderJourney", () => {
  it("says what is happening now, stage by stage", () => {
    expect(orderJourney(order({ payment_status: "awaiting" })).headline).toBe("We are waiting for your payment.")
    expect(orderJourney(order()).headline).toBe("We are getting your order ready.")
    expect(orderJourney(order({ fulfillment_status: "fulfilled" })).headline).toBe("We are packing your order.")
    expect(orderJourney(order({ fulfillment_status: "fulfilled", fulfillments: [{ packed_at: "2026-12-02" }] })).headline).toBe(
      "Your order is packed and waiting for the courier."
    )
    expect(orderJourney(order({ fulfillment_status: "shipped", fulfillments: [{ packed_at: "x", shipped_at: "y" }] })).headline).toBe(
      "Your order is on its way to you."
    )
  })

  it("a delivered order is finished, with every knot filled", () => {
    const j = orderJourney(order({ fulfillment_status: "delivered", fulfillments: [{ packed_at: "x", shipped_at: "y", delivered_at: "z" }] }))
    expect(j.finished).toBe(true)
    expect(j.steps.every((s) => s.done)).toBe(true)
    expect(j.steps.map((s) => s.label)).toEqual(["Placed", "Paid", "Made ready", "Packed", "On its way", "With you"])
  })

  it("a cancelled order stops there and never shows later stages", () => {
    const j = orderJourney(order({ status: "canceled" }))
    expect(j).toMatchObject({ finished: true, cancelled: true, headline: "This order was cancelled." })
    expect(j.steps.map((s) => s.label)).toEqual(["Placed", "Cancelled"])
  })

  it("a cash order is told it pays at collection, not that we wait for payment", () => {
    expect(orderJourney(order({ cash: true, payment_status: "authorized" })).headline).toBe("You pay in cash when you collect it.")
  })
})

describe("featuredOrder", () => {
  const delivered = { fulfillment_status: "delivered", fulfillments: [{ packed_at: "x", shipped_at: "y", delivered_at: "z" }] }
  it("puts the newest order still on its way first, even behind a newer finished one", () => {
    const list = [order({ id: "new-cancelled", status: "canceled" }), order({ id: "open" }), order({ id: "old", ...delivered })]
    expect(featuredOrder(list)?.id).toBe("open")
  })
  it("falls back to the newest when all are finished, and to nothing with no orders", () => {
    expect(featuredOrder([order({ id: "a", ...delivered }), order({ id: "b", ...delivered })])?.id).toBe("a")
    expect(featuredOrder([])).toBeNull()
    expect(featuredOrder(null)).toBeNull()
  })
})

describe("profileGaps and wording", () => {
  it("names what is missing as things to add", () => {
    expect(profileGaps({ email: "a@b.c" } as any)).toEqual(["your name", "a phone number", "a billing address"])
    expect(profileGaps({ first_name: "A", last_name: "B", phone: "1", addresses: [{ is_default_billing: true }] } as any)).toEqual([])
    expect(profileGaps(null)).toEqual([])
  })
  it("joins words and counts in plain English", () => {
    expect(joinWords(["a"])).toBe("a")
    expect(joinWords(["a", "b"])).toBe("a and b")
    expect(joinWords(["a", "b", "c"])).toBe("a, b and c")
    expect(countOf(1, "order", "orders")).toBe("1 order")
    expect(countOf(3, "order", "orders")).toBe("3 orders")
  })
})
