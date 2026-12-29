import { describe, expect, it } from "vitest"

import { moneyOutcome, returnedValue } from "../rma-money"

const rupees = (n: number) => `Rs ${n}`

describe("the money line of a claim, exchange or receipt", () => {
  it("counts only the pieces coming back, not the whole line", () => {
    const items = [
      { total: 3600, actions: [{ action: "RETURN_ITEM", amount: 1200 }] },
      { total: 900, actions: [{ action: "ITEM_ADD", amount: 900 }] },
      { total: 500 },
    ] as any
    expect(returnedValue(items)).toBe(1200)
  })

  it("says who owes whom, and that nothing moves by itself", () => {
    expect(moneyOutcome(600, rupees)).toMatch(/buyer will owe Rs 600\. Nothing is charged/)
    expect(moneyOutcome(-130, rupees)).toMatch(/You will owe the buyer Rs 130\. Nothing is refunded/)
    expect(moneyOutcome(0, rupees)).toBe("No money is owed either way.")
    expect(moneyOutcome(0.0000001, rupees)).toBe("No money is owed either way.")
  })
})
