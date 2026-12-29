import { describe, expect, it } from "vitest"

import { payView } from "../expected-pay"

const pay = (extra = {}) => ({ kind: "estimate" as const, amount: 4500, currency_code: "inr", basis_text: "From your own rate", ...extra })

describe("what a job should pay", () => {
  it("says estimated or agreed, in the job's own currency, with where it comes from", () => {
    expect(payView({ expected_pay: pay() })).toEqual({ kind: "estimate", low: "₹4,500.00", high: null, basis: "From your own rate" })
    expect(payView({ expected_pay: pay({ kind: "agreed", currency_code: "eur" }) })).toMatchObject({ kind: "agreed", low: "€4,500.00" })
  })
  it("shows a range only when the high end is higher", () => {
    expect(payView({ expected_pay: pay({ amount_max: 6000 }) })?.high).toBe("₹6,000.00")
    expect(payView({ expected_pay: pay({ amount_max: 4500 }) })?.high).toBeNull()
  })
  it("says a price is not set only when the server says one is due", () => {
    expect(payView({ expected_pay: null, price_unset: true })?.kind).toBe("unset")
    expect(payView({ expected_pay: null, price_unset: false })).toBeNull()
    expect(payView({})).toBeNull()
    expect(payView(null)).toBeNull()
  })
})
