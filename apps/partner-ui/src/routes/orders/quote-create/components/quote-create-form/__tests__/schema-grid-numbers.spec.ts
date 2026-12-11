import { describe, expect, it } from "vitest"

import { QuoteQuantitiesSchema, gridNumber } from "../schema"

/**
 * #2856 — the quantities grid hands typed numbers to the form as text. A typed
 * "5" used to fail `z.number()`, so no quote could be minted from the grid.
 */
describe("quote grid numbers", () => {
  it("turns typed text into a number", () => {
    expect(gridNumber.parse("5")).toBe(5)
    expect(gridNumber.parse(" 12.5 ")).toBe(12.5)
    expect(gridNumber.parse(7)).toBe(7)
  })

  it("keeps a blank cell as no value, never a zero", () => {
    expect(gridNumber.parse("")).toBeNull()
    expect(gridNumber.parse(undefined)).toBeNull()
    expect(gridNumber.parse(null)).toBeNull()
  })

  it("still refuses text that is not a number", () => {
    expect(gridNumber.safeParse("abc").success).toBe(false)
  })

  it("parses a basket typed into the grid", () => {
    const parsed = QuoteQuantitiesSchema.parse({
      quantities: { variant_a: "5", variant_b: "" },
      discounts: { variant_a: "10" },
      overrides: {},
    })
    expect(parsed.quantities).toEqual({ variant_a: 5, variant_b: null })
    expect(parsed.discounts).toEqual({ variant_a: 10 })
  })
})
