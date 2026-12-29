import { describe, expect, it } from "vitest"

import { runCostCurrency } from "./run-formatting"

describe("runCostCurrency", () => {
  it("takes the run's own currency over its design's", () => {
    expect(runCostCurrency({ cost_currency: "aud" }, { cost_currency: "eur" })).toBe("aud")
  })
  it("falls back to the design's, and names none when neither says", () => {
    expect(runCostCurrency({ cost_currency: " " }, { cost_currency: "inr" })).toBe("inr")
    expect(runCostCurrency({ cost_currency: null }, null)).toBeNull()
  })
})
