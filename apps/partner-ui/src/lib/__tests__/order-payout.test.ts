import { describe, expect, it } from "vitest"

import type { OrderPayout } from "../../hooks/api/partner-order-fee"
import { payoutNote, payoutRows } from "../order-payout"

describe("what an order pays", () => {
  const p = (over: Partial<OrderPayout>): OrderPayout => ({
    currency_code: "inr", state: "payable", goods: 35000, maker_pay: 0, refunded: 0, fee: 8500, shipping: 0,
    store_credit: 0, amount: 26500, paid: 0, to_recover: 0, paid_earlier: false, releasable_at: null, ...over,
  })
  it("lists only what applies, and the lines add up to the total", () => {
    const rows = payoutRows(p({ refunded: 5000, amount: 21500 }))
    expect(rows.map((r) => r.key)).toEqual(["goods", "refunded", "fee"])
    expect(rows.reduce((t, r) => t + (r.key === "goods" ? r.amount : -r.amount), 0)).toBe(21500)
    expect(payoutRows(p({ state: "cancelled" }))).toEqual([])
    expect(payoutRows(p({ state: "seller_collected" }))).toEqual([])
  })
  it("says first when money is to come back", () => {
    expect(payoutNote(p({ paid: 26500, amount: 20000, to_recover: 6500 }))).toBe("recover")
    expect(payoutNote(p({ state: "cancelled", paid: 26500, to_recover: 26500 }))).toBe("recover")
    expect(payoutNote(p({ paid: 26500 }))).toBe("paid")
    expect(payoutNote(p({ paid: 100 }))).toBe("part_paid")
    expect(payoutNote(p({ paid_earlier: true }))).toBe("paid")
    expect(payoutNote(p({}))).toBe("ready")
    expect(payoutNote(p({ state: "return_window" }))).toBe("return_window")
    expect(payoutNote(p({ state: "check_payment" }))).toBe("check_payment")
  })
})
