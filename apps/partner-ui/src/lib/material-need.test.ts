import { describe, expect, it } from "vitest"

import { canTakeFromJyt, neededFor, takeNow } from "./material-need"

describe("how much fabric to take", () => {
  it("one piece × pieces, without float noise; nothing while a figure is missing", () => {
    expect(neededFor("2.3", 80)).toBe(184)
    expect(neededFor(0.1, 3)).toBe(0.3)
    for (const [a, b] of [["", 3], [2, ""], [0, 5], [-1, 5], ["x", 2]]) expect(neededFor(a, b)).toBe(0)
  })

  it("the need, the smallest amount, or all that is left, and says which", () => {
    expect(takeNow(184, 3, 200)).toEqual({ amount: 184, why: "needed" })
    expect(takeNow(3, 3, 200)).toEqual({ amount: 3, why: "needed" })
    expect(takeNow(2.3, 3, 200)).toEqual({ amount: 3, why: "minimum" })
    expect(takeNow(184, 3, 60)).toEqual({ amount: 60, why: "short" })
    // Under 3 m left: the server's minimum is the whole remainder.
    expect(takeNow(1, 2.2, 2.2)).toEqual({ amount: 2.2, why: "minimum" })
    expect(takeNow(1, null, 20)).toEqual({ amount: 1, why: "needed" })
    expect(takeNow(0, 3, 20)).toBeNull()
    expect(takeNow(5, 3, 0)).toBeNull()
  })
})

describe("a fabric already on the design", () => {
  const line = { inventory_item_id: "i1", inventory_item: { title: "Test linen" } }
  const offers = [{ id: "i1", title: "Test Linen " }]
  it("can be taken while JYT has it and none is set aside", () => {
    expect(canTakeFromJyt(line, offers, [])).toBe(true)
    expect(canTakeFromJyt(line, offers, [{ title: "test linen", status: "lapsed" }, { title: "Test linen", status: "closed" }, { title: "Other", status: "active" }])).toBe(true)
    expect(canTakeFromJyt(line, offers, [{ title: "Test linen", status: "awaiting_payment" }])).toBe(false)
    expect(canTakeFromJyt(line, [{ id: "i2" }], [])).toBe(false)
  })
})
