import { decideAmend, decideReprice } from "../mutate-design-order"

const cart = { id: "01FAKECART", completed_at: null, metadata: null } as any

describe("decideReprice — quantity", () => {
  const base = { cart, currentUnitPrice: 6000, currentQuantity: 1 }

  it("sets quantity and the per-piece price together", () => {
    expect(decideReprice({ ...base, unitPrice: 1000, quantity: 6 })).toEqual({
      ok: true,
      unit_price: 1000,
      previous: 6000,
      quantity: 6,
      previous_quantity: 1,
    })
  })

  it("keeps the price when only a quantity is given", () => {
    expect(decideReprice({ ...base, unitPrice: undefined, quantity: 3 })).toEqual({
      ok: true,
      unit_price: 6000,
      previous: 6000,
      quantity: 3,
      previous_quantity: 1,
    })
  })

  it("keeps the quantity when only a price is given", () => {
    expect(
      decideReprice({ cart, currentUnitPrice: 1000, currentQuantity: 6, unitPrice: 1200 })
    ).toEqual({
      ok: true,
      unit_price: 1200,
      previous: 1000,
      quantity: 6,
      previous_quantity: 6,
    })
  })

  it("allows the same price with a new quantity — that is a change", () => {
    const out = decideReprice({ ...base, unitPrice: 6000, quantity: 2 })
    expect(out.ok).toBe(true)
  })

  it("refuses when neither the price nor the quantity changes", () => {
    const out = decideReprice({
      cart,
      currentUnitPrice: 1000,
      currentQuantity: 6,
      unitPrice: 1000,
      quantity: 6,
    })
    expect(out).toEqual({
      ok: false,
      reason: "unchanged",
      message: "This line is already 6 × 1000.",
    })
  })

  it("refuses a quantity equal to the current one on its own", () => {
    const out = decideReprice({ ...base, unitPrice: undefined, quantity: 1 })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.reason).toBe("unchanged")
  })

  it.each([[0], [-1], [1.5], [10001], [1e12], ["6"], [""], [null], [true], [[6]], [{}]])(
    "refuses quantity %p as not_a_quantity",
    (bad) => {
      const out = decideReprice({ ...base, unitPrice: 1000, quantity: bad })
      expect(out.ok).toBe(false)
      if (!out.ok) {
        expect(out.reason).toBe("not_a_quantity")
        expect(out.message).toMatch(/whole number from 1 to 10000/)
      }
    }
  )

  it("still refuses a body with neither field as not_a_price", () => {
    const out = decideReprice({ ...base, unitPrice: undefined })
    expect(out.ok).toBe(false)
    if (!out.ok) {
      expect(out.reason).toBe("not_a_price")
      expect(out.message).toMatch(/Give unit_price, quantity, or both/)
    }
  })

  it.each([[null], [""], [0], [-5], ["abc"]])(
    "still refuses price %p even with a good quantity",
    (bad) => {
      const out = decideReprice({ ...base, unitPrice: bad, quantity: 6 })
      expect(out.ok).toBe(false)
      if (!out.ok) expect(out.reason).toBe("not_a_price")
    }
  )

  it("refuses a quantity alone on a line with no price", () => {
    const out = decideReprice({ cart, currentUnitPrice: null, unitPrice: undefined, quantity: 6 })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.reason).toBe("not_a_price")
  })

  it("reads a line with no recorded quantity as one piece", () => {
    const out = decideReprice({ cart, currentUnitPrice: 6000, unitPrice: 1000, quantity: 6 })
    expect(out.ok && out.previous_quantity).toBe(1)
  })

  it("refuses a converted or cancelled order before looking at the quantity", () => {
    const converted = decideReprice({ ...base, unitPrice: 1000, quantity: 0, hasLinkedOrder: true })
    expect(converted.ok).toBe(false)
    if (!converted.ok) expect(converted.reason).toBe("cart_completed")

    const cancelled = decideReprice({
      ...base,
      cart: { ...cart, metadata: { cancelled_at: "2027-01-01T00:00:00.000Z" } },
      unitPrice: 1000,
      quantity: 6,
    })
    expect(cancelled.ok).toBe(false)
    if (!cancelled.ok) expect(cancelled.reason).toBe("cancelled")
  })
})

describe("decideAmend — quantities for added designs", () => {
  const base = {
    cart,
    currentLines: [{ line_item_id: "01FAKELINE1", design_id: "01FAKEOLD" }],
    addDesignIds: ["01FAKENEW"],
  }

  it("returns the checked quantities", () => {
    const out = decideAmend({ ...base, quantities: { "01FAKENEW": 6 } })
    expect(out.ok && out.quantities).toEqual({ "01FAKENEW": 6 })
  })

  it("is empty when none are given — every added design is one piece", () => {
    const out = decideAmend(base)
    expect(out.ok && out.quantities).toEqual({})
  })

  it.each([[0], [1.5], ["6"], [10001], [null]])("refuses quantity %p as bad_quantity", (bad) => {
    const out = decideAmend({ ...base, quantities: { "01FAKENEW": bad } })
    expect(out.ok).toBe(false)
    if (!out.ok) expect(out.reason).toBe("bad_quantity")
  })

  it("refuses a quantity for a design already on the order, pointing at reprice", () => {
    const out = decideAmend({ ...base, quantities: { "01FAKEOLD": 6 } })
    expect(out.ok).toBe(false)
    if (!out.ok) {
      expect(out.reason).toBe("bad_quantity")
      expect(out.message).toMatch(/reprice that line with a quantity/)
    }
  })
})
