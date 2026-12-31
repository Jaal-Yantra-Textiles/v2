import { deliveredUncounted } from "../delivered-uncounted"

const NOW = new Date("2026-12-22T06:00:00Z")
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 864e5).toISOString()
const line = (id: string, quantity: number, received: number[] = [], title = id) => ({
  id,
  quantity,
  line_fulfillments: received.map((quantity_delta) => ({ quantity_delta })),
  inventory_items: [{ title }],
})

// The Suryaloom parcel at Meridian Tailors: courier delivered 19 Dec, nothing counted.
const suryaloom = {
  status: "Delivered",
  updated_at: daysAgo(3),
  orderlines: [line("denim", 10, [], "Handloom Indigo Denim"), line("twill", 10), line("khadi", 10), line("linen", 1), line("brown", 10)],
}

describe("delivered by the courier, not counted in", () => {
  it("a delivered order with nothing received owes its whole quantity", () => {
    const r = deliveredUncounted(suryaloom, [], NOW)!
    expect(r.awaiting_quantity).toBe(41)
    expect(r.lines).toHaveLength(5)
    expect(r.lines[0]).toMatchObject({ title: "Handloom Indigo Denim", ordered: 10, received: 0, awaiting_count: 10 })
    expect(r.days_since_delivered).toBe(3)
  })

  it("counts only what is still missing once part is received", () => {
    const r = deliveredUncounted(
      { ...suryaloom, orderlines: [line("denim", 10, [6]), line("twill", 10, [10])] },
      [],
      NOW
    )!
    expect(r.awaiting_quantity).toBe(4)
    expect(r.lines.map((l) => l.line_id)).toEqual(["denim"])
  })

  it("a fully counted order is not listed", () => {
    expect(deliveredUncounted({ ...suryaloom, orderlines: [line("denim", 10, [4, 6])] }, [], NOW)).toBeNull()
    // Over-receipt is not a debt either.
    expect(deliveredUncounted({ ...suryaloom, orderlines: [line("denim", 10, [12])] }, [], NOW)).toBeNull()
  })

  it("goods a receiver already recorded as short are not waiting for a count", () => {
    const order = { ...suryaloom, orderlines: [line("denim", 10, [7])] }
    expect(deliveredUncounted(order, [{ inventory_order_line_id: "denim", quantity: 3, status: "open" }], NOW)).toBeNull()
    expect(
      deliveredUncounted(order, [{ inventory_order_line_id: "denim", quantity: 1, status: "resolved" }], NOW)!.awaiting_quantity
    ).toBe(2)
  })

  it("only an order the courier DELIVERED: shipped, processing or cancelled is someone else's list", () => {
    for (const status of ["Shipped", "Processing", "Pending", "Cancelled", "", null]) {
      expect(deliveredUncounted({ ...suryaloom, status }, [], NOW)).toBeNull()
    }
  })

  it("leaves out orders delivered long ago, but keeps one whose date cannot be read", () => {
    expect(deliveredUncounted({ ...suryaloom, updated_at: daysAgo(60) }, [], NOW)).not.toBeNull()
    expect(deliveredUncounted({ ...suryaloom, updated_at: daysAgo(61) }, [], NOW)).toBeNull()
    const undated = deliveredUncounted({ ...suryaloom, updated_at: null }, [], NOW)!
    expect(undated.awaiting_quantity).toBe(41)
    expect(undated.days_since_delivered).toBeNull()
  })

  it("an order with no lines is not listed", () => {
    expect(deliveredUncounted({ status: "Delivered", updated_at: daysAgo(1), orderlines: [] }, [], NOW)).toBeNull()
    expect(deliveredUncounted({ status: "Delivered", updated_at: daysAgo(1) }, [], NOW)).toBeNull()
  })
})
