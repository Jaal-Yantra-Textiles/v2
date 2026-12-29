import { describe, expect, it } from "vitest"

import { taskCostPayload, taskCurrency } from "../task-currency"

const store = (...codes: Array<[string, boolean]>) => [
  { supported_currencies: codes.map(([currency_code, is_default]) => ({ currency_code, is_default })) },
]

describe("the currency a task's cost is written in", () => {
  it("is the task's own, whatever the store sells in", () => {
    expect(taskCurrency({ cost_currency: "EUR" }, store(["inr", true]))).toBe("eur")
  })
  it("else the store's default, not its first", () => {
    expect(taskCurrency({ cost_currency: null }, store(["inr", false], ["aud", true]))).toBe("aud")
    expect(taskCurrency({ cost_currency: " " }, store(["usd", false]))).toBe("usd")
  })
  it("is never guessed", () => {
    expect(taskCurrency({}, [])).toBeNull()
    expect(taskCurrency({}, [], "EUR")).toBe("eur")
    expect(taskCurrency({}, store(["inr", true]), "eur")).toBe("inr")
    expect(taskCurrency(undefined, undefined)).toBeNull()
    expect(taskCurrency({}, [{ supported_currencies: null }])).toBeNull()
  })
})

describe("what finishing sends", () => {
  it("names the currency beside the cost", () => {
    expect(taskCostPayload("120.5", "aud")).toEqual({ actual_cost: 120.5, cost_currency: "aud" })
  })
  it("leaves the currency out when it is not known, and everything out when no cost is given", () => {
    expect(taskCostPayload("120", null)).toEqual({ actual_cost: 120 })
    for (const typed of ["", "0", "-4", "abc"]) expect(taskCostPayload(typed, "inr")).toBeUndefined()
  })
})
