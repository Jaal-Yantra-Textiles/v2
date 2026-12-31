import { describe, expect, it } from "vitest"

import { unitCostFor, wholePacks } from "./jyt-pack"

const pack = { size: 12, discount_percent: 10 }

describe("whole packs", () => {
  it("exact packs, or all that is left of one; never a cut length", () => {
    expect(wholePacks(12, pack, 50)).toBe(1)
    expect(wholePacks(36, pack, 50)).toBe(3)
    expect(wholePacks(11.8, pack, 11.8)).toBe(1)
    expect(wholePacks(11.8, pack, 50)).toBe(0)
    expect(wholePacks(11.5, pack, 11.5)).toBe(0)
    expect(wholePacks(12, null, 12)).toBe(0)
  })
  it("the pack price is for all of it or none", () => {
    expect(unitCostFor(100, 36, pack, 50)).toEqual({ unit_cost: 90, packs: 3 })
    expect(unitCostFor(100, 37, pack, 50)).toEqual({ unit_cost: 100, packs: 0 })
  })
})
