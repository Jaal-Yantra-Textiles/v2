import { describe, expect, it } from "vitest"

import { cardLine } from "./card-pay"

describe("the line a partner reads before paying by card", () => {
  it("says the charge, the rupees, the rate and the rate's day", () => {
    expect(
      cardLine({ amount_inr: 4800, charge_currency: "aud", charged_amount: 86.4, fx_rate: 0.018, fx_rate_date: "2026-12-31" })
    ).toBe("You pay A$86.40 (₹4,800.00 at 0.018, ECB rate of 31 December 2026).")
  })
})
