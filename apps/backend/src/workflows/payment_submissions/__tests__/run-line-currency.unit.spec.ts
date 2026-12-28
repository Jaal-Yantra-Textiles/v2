import { runLineCurrency } from "../create-payment-submission"

describe("runLineCurrency (#3097)", () => {
  it("the caller's stated currency wins", () => {
    expect(runLineCurrency("AUD", [{ id: "r1", cost_currency: "inr" }], "inr")).toBe("aud")
  })
  it("else the runs' cost_currency", () => {
    expect(runLineCurrency(undefined, [{ id: "r1", cost_currency: "AUD" }, { id: "r2", cost_currency: "aud" }], "inr")).toBe("aud")
  })
  it("runs with no currency are in the payout's currency (no conversion)", () => {
    expect(runLineCurrency(null, [{ id: "r1", cost_currency: null }], "inr")).toBe("inr")
  })
  it("refuses one line that mixes currencies", () => {
    expect(() => runLineCurrency(undefined, [{ id: "r1", cost_currency: "aud" }, { id: "r2", cost_currency: "inr" }], "inr")).toThrow(
      /different currencies/
    )
  })
})
