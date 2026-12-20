import { describe, expect, it } from "vitest"

import { parsePrice, toDraftItems } from "./draft-create"

describe("#2943 draft order lines", () => {
  it("reads a typed price; blank or nonsense is no price", () => {
    expect(parsePrice("1250")).toBe(1250)
    expect(parsePrice(" 99.5 ")).toBe(99.5)
    expect(parsePrice("")).toBeUndefined()
    expect(parsePrice("abc")).toBeUndefined()
    expect(parsePrice("-1")).toBeUndefined()
  })

  it("a catalogue line without a typed price keeps the catalogue price", () => {
    expect(
      toDraftItems([{ key: "a", kind: "variant", variant_id: "variant_1", label: "Stole", quantity: 2, price: "" }])
    ).toEqual({ items: [{ variant_id: "variant_1", quantity: 2 }] })
  })

  it("a typed price overrides for this order", () => {
    expect(
      toDraftItems([{ key: "a", kind: "variant", variant_id: "variant_1", label: "Stole", quantity: 1, price: "900" }])
    ).toEqual({ items: [{ variant_id: "variant_1", quantity: 1, unit_price: 900 }] })
  })

  it("a new item needs a name and a price", () => {
    expect(toDraftItems([{ key: "a", kind: "new", title: "", quantity: 1, price: "10" }])).toHaveProperty("error")
    expect(toDraftItems([{ key: "a", kind: "new", title: "Shawl", quantity: 1, price: "" }])).toHaveProperty("error")
    expect(toDraftItems([{ key: "a", kind: "new", title: " Shawl ", quantity: 3, price: "4500" }])).toEqual({
      items: [{ new_product: { title: "Shawl", price: 4500 }, quantity: 3 }],
    })
  })

  it("no lines, or a quantity below 1, is refused", () => {
    expect(toDraftItems([])).toHaveProperty("error")
    expect(
      toDraftItems([{ key: "a", kind: "variant", variant_id: "v", label: "x", quantity: 0, price: "" }])
    ).toHaveProperty("error")
  })
})
