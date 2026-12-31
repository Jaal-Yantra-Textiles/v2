import {
  buildOrderInvoiceVars,
  capturedOnBalanceCollections,
  planScheduleResync,
} from "../order-invoice"

// Order #5005 (Marlo) on 2026-10-31: deposit 94.43 paid on a 314.77 deal, then
// an edit raised the order to 441.79 and left the schedule at 220.34.
const schedule = {
  id: "sched_101",
  currency_code: "aud",
  total_due: 314.77,
  deposit_amount: 94.43,
  deposit_status: "paid",
  balance_amount: 220.34,
  balance_status: "due",
}
const editedOrder = {
  currency_code: "aud",
  total: 441.79,
  summary: { pending_difference: 347.36, paid_total: 94.43 },
}

describe("planScheduleResync", () => {
  it("moves the balance to what the edited order says is owed", () => {
    const plan = planScheduleResync({ schedule, order: editedOrder })
    expect(plan).toMatchObject({
      action: "resync",
      total_due: 441.79,
      balance_amount: 347.36,
      previous: { total_due: 314.77, balance_amount: 220.34 },
    })
  })

  it("does nothing when the schedule already matches", () => {
    const plan = planScheduleResync({
      schedule: { ...schedule, total_due: 441.79, balance_amount: 347.36 },
      order: editedOrder,
    })
    expect(plan.action).toBe("noop")
  })

  it("refuses when the paid figure is not the deposit", () => {
    const plan = planScheduleResync({
      schedule,
      order: { ...editedOrder, summary: { pending_difference: 300, paid_total: 141.79 } },
    })
    expect(plan.action).toBe("refuse")
  })

  it("refuses an unpaid deposit and a currency mismatch", () => {
    expect(
      planScheduleResync({ schedule: { ...schedule, deposit_status: "pending" }, order: editedOrder })
        .action
    ).toBe("refuse")
    expect(
      planScheduleResync({ schedule, order: { ...editedOrder, currency_code: "inr" } }).action
    ).toBe("refuse")
  })

  it("leaves a paid balance and a settled order alone", () => {
    expect(
      planScheduleResync({ schedule: { ...schedule, balance_status: "paid" }, order: editedOrder })
        .action
    ).toBe("noop")
    expect(
      planScheduleResync({
        schedule,
        order: { ...editedOrder, summary: { pending_difference: 0, paid_total: 441.79 } },
      }).action
    ).toBe("noop")
  })
})

describe("buildOrderInvoiceVars", () => {
  const order = {
    id: "order_5005",
    display_id: 5005,
    email: "marlo@example.com",
    currency_code: "aud",
    shipping_address: { first_name: "Sunda" },
    item_total: 396.82,
    shipping_total: 44.97,
    total: 441.79,
    summary: { pending_difference: 347.36, paid_total: 94.43 },
    items: [
      { product_title: "Handwoven Robe", variant_title: "Linen", quantity: 2, unit_price: 33.51 },
      { product_title: "Handwoven Scarf", variant_title: "One Size", quantity: 1, unit_price: 0 },
    ],
  }

  it("renders every line, with a free replacement shown as no charge", () => {
    const vars = buildOrderInvoiceVars({ order, pay_url: "https://pay/x", now: new Date("2026-10-31") })
    expect(vars.customer_first_name).toBe("Sunda")
    expect(vars.lines).toHaveLength(2)
    expect(vars.lines[0]).toMatchObject({ title: "Handwoven Robe", variant: "Linen", quantity: 2 })
    expect(vars.lines[0].line_total).toContain("67.02")
    expect(vars.lines[1]).toMatchObject({ unit_price: "No charge", line_total: "No charge" })
    expect(vars.lines[1].note).toMatch(/Replacement/)
    expect(vars.balance_due).toContain("347.36")
    expect(vars.pay_url).toBe("https://pay/x")
    expect(vars.order_total).toContain("441.79")
  })

  it("Lars #5022: shows paid NET of refunds and the credit, so the figures add up", () => {
    const vars = buildOrderInvoiceVars({
      order: {
        ...order,
        item_total: 180,
        shipping_total: 15,
        total: 165,
        summary: { pending_difference: 60, paid_total: 195, refunded_total: 90 },
      },
      pay_url: "https://cicilabel.com/pay/balance/x",
    })
    expect(vars.paid).toContain("105.00")
    expect(vars.credits).toMatch(/^−.*30\.00$/)
    expect(vars.order_total).toContain("165.00")
    expect(vars.balance_due).toContain("60.00")
  })

  it("no credit row when items + shipping equal the total", () => {
    const vars = buildOrderInvoiceVars({ order })
    expect(vars.credits).toBe("")
    expect(vars.paid).toContain("94.43")
  })

  it("hides the balance and the link when nothing is owed", () => {
    const vars = buildOrderInvoiceVars({
      order: { ...order, summary: { pending_difference: 0, paid_total: 441.79 } },
      pay_url: "https://pay/x",
    })
    expect(vars.balance_due).toBe("")
    expect(vars.pay_url).toBe("")
  })
})

// Order #5005 again, 2026-11-02: the hosted page charged the stale session's
// 220.34 against a 347.36 balance, leaving 127.02 owed.
describe("planScheduleResync — a part-paid balance", () => {
  const partPaid = {
    currency_code: "aud",
    total: 441.79,
    summary: { pending_difference: 127.02, paid_total: 314.77 },
  }
  const movedSchedule = { ...schedule, total_due: 441.79, balance_amount: 347.36 }

  it("moves the balance to what is still owed when the extra was paid on the balance", () => {
    const plan = planScheduleResync({ schedule: movedSchedule, order: partPaid, balance_captured: 220.34 })
    expect(plan).toMatchObject({
      action: "resync",
      total_due: 441.79,
      balance_amount: 127.02,
      previous: { total_due: 441.79, balance_amount: 347.36 },
    })
  })

  it("still refuses when nobody says where the extra money came from", () => {
    expect(planScheduleResync({ schedule: movedSchedule, order: partPaid }).action).toBe("refuse")
  })

  it("refuses when the balance captures do not explain what was paid", () => {
    expect(
      planScheduleResync({ schedule: movedSchedule, order: partPaid, balance_captured: 200 }).action
    ).toBe("refuse")
  })
})

describe("capturedOnBalanceCollections", () => {
  it("counts captures on the balance's collection and ignores the deposit's", () => {
    const order = {
      payment_collections: [
        { status: "completed", payments: [{ amount: 94.43, captured_at: "2026-09-04" }] },
        {
          status: "partially_authorized",
          payments: [
            { amount: 220.34, captured_at: "2026-11-02" },
            { amount: 50, captured_at: null },
            { amount: 10, captured_at: "2026-11-02", canceled_at: "2026-11-02" },
          ],
        },
      ],
    }
    expect(capturedOnBalanceCollections(order)).toBe(220.34)
  })

  it("is 0 for an order with no collections", () => {
    expect(capturedOnBalanceCollections({})).toBe(0)
  })
})
