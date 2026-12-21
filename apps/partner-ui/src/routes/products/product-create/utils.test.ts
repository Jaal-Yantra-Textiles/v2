import { describe, expect, it } from "vitest"

import { initialStock, normalizeVariants } from "./utils"

const base = { title: "Ivory", options: { Colour: "Ivory" }, variant_rank: 0, should_create: true } as any

describe("initialStock (#2992)", () => {
  it("sends a whole number typed for a counted variant", () => {
    expect(initialStock({ manage_inventory: true, stock_quantity: "4" })).toBe(4)
  })
  it("is 0 when blank, not counted, a kit, a fraction or negative", () => {
    expect(initialStock({ manage_inventory: true, stock_quantity: "" })).toBe(0)
    expect(initialStock({ manage_inventory: false, stock_quantity: 4 })).toBe(0)
    expect(initialStock({ manage_inventory: true, inventory_kit: true, stock_quantity: 4 })).toBe(0)
    expect(initialStock({ manage_inventory: true, stock_quantity: 1.5 })).toBe(0)
    expect(initialStock({ manage_inventory: true, stock_quantity: -1 })).toBe(0)
  })
})

describe("normalizeVariants stock_quantity", () => {
  it("adds stock_quantity only when there is stock to save", () => {
    const [a, b, c] = normalizeVariants(
      [
        { ...base, manage_inventory: true, stock_quantity: "3" },
        { ...base, title: "Rust", manage_inventory: true, stock_quantity: "" },
        { ...base, title: "Free", manage_inventory: false, stock_quantity: "9" },
      ],
      {}
    ) as any[]
    expect(a.stock_quantity).toBe(3)
    expect("stock_quantity" in b).toBe(false)
    expect("stock_quantity" in c).toBe(false)
  })
})
