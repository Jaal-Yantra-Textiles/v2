import { planCloseAsReceived } from "../plan-close-as-received"

const base = {
  order_id: "inv_order_1",
  status: "Shipped",
  metadata: {},
  confirmed_on_books: false,
}

describe("planCloseAsReceived", () => {
  it("closes an order whose typed receipts cover every line", () => {
    const plan = planCloseAsReceived({
      ...base,
      lines: [
        { id: "l1", quantity: 10, received: 10 },
        { id: "l2", quantity: 5, received: 6 },
      ],
    })
    expect(plan).toEqual({ ok: true, mode: "covered", short_lines: [] })
  })

  it("treats integer-rounded receipts (45.2 ordered, 45 stored) as covered", () => {
    const plan = planCloseAsReceived({
      ...base,
      lines: [{ id: "l1", quantity: 45.2, received: 45 }],
    })
    expect(plan.ok && plan.mode).toBe("covered")
  })

  it("refuses a real shortfall unless the operator confirmed it is on the books", () => {
    const lines = [{ id: "l1", quantity: 30, received: 0 }]
    const refused = planCloseAsReceived({ ...base, lines })
    expect(refused.ok).toBe(false)
    expect(!refused.ok && refused.reason).toContain("l1: 0 of 30")

    const confirmed = planCloseAsReceived({ ...base, lines, confirmed_on_books: true })
    expect(confirmed).toEqual({
      ok: true,
      mode: "confirmed",
      short_lines: [{ line_id: "l1", ordered: 30, received: 0 }],
    })
  })

  it("refuses an order whose receipts were reversed by hand, even if confirmed", () => {
    const plan = planCloseAsReceived({
      ...base,
      status: "Partial",
      metadata: { reversal_note: "Reversed 9 incorrect fulfillments" },
      confirmed_on_books: true,
      lines: [{ id: "l1", quantity: 16, received: 16 }],
    })
    expect(plan.ok).toBe(false)
    expect(!plan.ok && plan.reason).toContain("reversed by hand")
  })

  describe("a hand-reversed order someone has ruled on (inv_order_01FAKE0012)", () => {
    const reversed = {
      ...base,
      status: "Partial",
      metadata: { reversal_note: "Reversed 9 incorrect fulfillments" },
      reversal_ruled: true,
    }
    const short = [
      { id: "l1", quantity: 16, received: 16 },
      { id: "l2", quantity: 80, received: 0 },
    ]

    it("closes short when it is also confirmed, and names the short lines", () => {
      expect(
        planCloseAsReceived({ ...reversed, confirmed_on_books: true, lines: short })
      ).toEqual({
        ok: true,
        mode: "confirmed",
        short_lines: [{ line_id: "l2", ordered: 80, received: 0 }],
      })
    })

    it("does not let the ruling stand in for confirmed_on_books", () => {
      const plan = planCloseAsReceived({ ...reversed, lines: short })
      expect(plan.ok).toBe(false)
      expect(!plan.ok && plan.reason).toContain("l2: 0 of 80")
    })

    it("does not open a status that cannot be closed", () => {
      const plan = planCloseAsReceived({
        ...reversed,
        status: "Cancelled",
        confirmed_on_books: true,
        lines: short,
      })
      expect(plan.ok).toBe(false)
    })
  })

  it("closes a Processing order whose receipts cover every line (Devnath Handloom bill 573, 2026-11-02)", () => {
    const plan = planCloseAsReceived({
      ...base,
      status: "Processing",
      lines: [
        { id: "l1", quantity: 10, received: 10 },
        { id: "l2", quantity: 14.5, received: 14.5 },
      ],
    })
    expect(plan).toEqual({ ok: true, mode: "covered", short_lines: [] })
  })

  it("never closes a short Processing order, even when the operator confirms it", () => {
    const plan = planCloseAsReceived({
      ...base,
      status: "Processing",
      confirmed_on_books: true,
      lines: [{ id: "l1", quantity: 10, received: 4 }],
    })
    expect(plan.ok).toBe(false)
    expect(!plan.ok && plan.reason).toContain("confirmed_on_books does not apply")
  })

  it.each(["Pending", "Ready for Delivery", "Delivered", "Cancelled", null])(
    "refuses status %s",
    (status) => {
      const plan = planCloseAsReceived({
        ...base,
        status,
        confirmed_on_books: true,
        lines: [{ id: "l1", quantity: 1, received: 1 }],
      })
      expect(plan.ok).toBe(false)
    }
  )

  it("refuses an order with no quantified lines", () => {
    const plan = planCloseAsReceived({
      ...base,
      confirmed_on_books: true,
      lines: [{ id: "l1", quantity: 0, received: 0 }],
    })
    expect(plan.ok).toBe(false)
  })

  it("closes a Partial order only when its receipts cover it", () => {
    const plan = planCloseAsReceived({
      ...base,
      status: "Partial",
      lines: [{ id: "l1", quantity: 10, received: 10 }],
    })
    expect(plan.ok && plan.mode).toBe("covered")
  })
})
