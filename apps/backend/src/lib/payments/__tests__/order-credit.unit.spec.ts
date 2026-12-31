import { planOrderCredit, owedAfterCredit, scheduleAfterCredit } from "../order-credit-plan"
import {
  appendOrderMetadata,
  buildCreditEmailVars,
  CREDIT_EMAILS_METADATA_KEY,
} from "../order-credit-email-vars"
import { ORDER_CREDIT_APPLIED_HTML, ORDER_CREDIT_APPLIED_SUBJECT } from "../order-credit-applied-template"

jest.mock("../../../workflows/email/workflows/send-notification-email", () => ({
  sendNotificationEmailWorkflow: () => ({ run: jest.fn() }),
}))
jest.mock("../../../modules/partner_billing/resolve-retail-partner", () => ({
  resolveRetailPartnerId: async () => null,
}))

import { renderCreditEmail } from "../apply-order-credit"

/**
 * Order #5022: A$180 deposit order, A$90 deposit paid, A$90 balance not due.
 * The buyer paid A$30 by bank transfer; she should now owe A$60.
 */
const schedule = {
  id: "psch_1",
  total_due: 180,
  deposit_amount: 90,
  deposit_status: "paid",
  balance_amount: 90,
  balance_status: "not_due",
  balance_trigger: "manual",
}
const order = { id: "order_5022", status: "pending", pending_difference: 90 }

describe("planOrderCredit", () => {
  it("takes the credit off what is owed and lowers the schedule balance and total", () => {
    const plan = planOrderCredit({ amount: 30, order, schedule })
    expect(plan).toEqual({
      ok: true,
      amount: 30,
      owed_before: 90,
      owed_after: 60,
      schedule_change: {
        id: "psch_1",
        total_due: { before: 180, after: 150 },
        balance_amount: { before: 90, after: 60 },
        deposit_amount: 90,
      },
    })
  })

  it("plans no schedule change for an order without a schedule", () => {
    const plan = planOrderCredit({ amount: 30, order, schedule: null })
    expect(plan).toMatchObject({ ok: true, owed_after: 60, schedule_change: null })
  })

  it("allows crediting exactly what is owed", () => {
    expect(planOrderCredit({ amount: 90, order, schedule })).toMatchObject({ ok: true, owed_after: 0 })
  })

  it("refuses a credit larger than what the order owes", () => {
    expect(planOrderCredit({ amount: 90.01, order, schedule: null })).toMatchObject({
      ok: false,
      code: "exceeds_owed",
    })
  })

  it("refuses a credit larger than the schedule's unpaid balance", () => {
    const plan = planOrderCredit({
      amount: 50,
      order: { ...order, pending_difference: 120 },
      schedule: { ...schedule, balance_amount: 40 },
    })
    expect(plan).toMatchObject({ ok: false, code: "exceeds_schedule_balance" })
  })

  it("refuses when nothing is owed", () => {
    expect(planOrderCredit({ amount: 1, order: { ...order, pending_difference: 0 }, schedule: null })).toMatchObject({
      ok: false,
      code: "nothing_owed",
    })
  })

  it("refuses when the balance link is already out", () => {
    expect(planOrderCredit({ amount: 30, order, schedule: { ...schedule, balance_status: "due" } })).toMatchObject({
      ok: false,
      code: "balance_raised",
    })
  })

  it("refuses a paid or waived balance, a cancelled order and a non-positive amount", () => {
    expect(planOrderCredit({ amount: 30, order, schedule: { ...schedule, balance_status: "paid" } })).toMatchObject({
      ok: false,
      code: "schedule_settled",
    })
    expect(planOrderCredit({ amount: 30, order: { ...order, status: "canceled" }, schedule })).toMatchObject({
      ok: false,
      code: "order_canceled",
    })
    expect(planOrderCredit({ amount: 0, order, schedule })).toMatchObject({ ok: false, code: "bad_amount" })
  })

  it("does the math in cents", () => {
    expect(owedAfterCredit(90.1, 30.05)).toBe(60.05)
    expect(owedAfterCredit(10, 10)).toBe(0)
    expect(scheduleAfterCredit({ ...schedule, total_due: "180.10", balance_amount: "90.10" }, 0.1)).toMatchObject({
      total_due: { before: 180.1, after: 180 },
      balance_amount: { before: 90.1, after: 90 },
    })
  })
})

describe("buildCreditEmailVars", () => {
  const o = {
    id: "order_5022",
    display_id: 5022,
    email: "buyer@example.com",
    currency_code: "aud",
    customer: { first_name: "Mira" },
  }

  it("says the credit, the currency, the reason and what is still owed", () => {
    const vars = buildCreditEmailVars({
      order: o,
      schedule,
      credit_amount: 30,
      owed_after: 60,
      reason: "Paid A$30 directly by bank transfer",
      note: "  ",
      now: new Date("2026-11-30T00:00:00Z"),
    })
    expect(vars).toMatchObject({
      customer_first_name: "Mira",
      order_display_id: "#5022",
      currency_upper: "AUD",
      credit_amount: "A$30.00",
      reason: "Paid A$30 directly by bank transfer",
      note: null,
      amount_still_owed: "A$60.00",
      balance_when: "when your order is ready",
      paid_in_full: false,
      current_year: "2026",
    })
  })

  it("says nothing more to pay when the credit clears the order", () => {
    const vars = buildCreditEmailVars({ order: o, schedule, credit_amount: 90, owed_after: 0, reason: "x" })
    expect(vars.amount_still_owed).toBeNull()
    expect(vars.balance_when).toBeNull()
    expect(vars.paid_in_full).toBe(true)
  })

  it("promises no later link without a not-due schedule", () => {
    const vars = buildCreditEmailVars({ order: o, schedule: null, credit_amount: 30, owed_after: 60, reason: "x" })
    expect(vars.balance_when).toBeNull()
  })

  it("renders the code copy of the template", () => {
    const vars = buildCreditEmailVars({
      order: o,
      schedule,
      credit_amount: 30,
      owed_after: 60,
      reason: "Paid A$30 directly by bank transfer",
      note: "Thanks for sending it over.",
    })
    const out = renderCreditEmail({ subject: ORDER_CREDIT_APPLIED_SUBJECT, html: ORDER_CREDIT_APPLIED_HTML }, vars)
    expect(out.subject).toBe("We've taken A$30.00 off order #5022")
    expect(out.html).toContain("A$30.00 (AUD)")
    expect(out.html).toContain("Paid A$30 directly by bank transfer")
    expect(out.html).toContain("Thanks for sending it over.")
    expect(out.html).toContain("You now owe A$60.00")
    expect(out.html).not.toContain("Nothing more to pay")

    const cleared = renderCreditEmail(
      { subject: ORDER_CREDIT_APPLIED_SUBJECT, html: ORDER_CREDIT_APPLIED_HTML },
      buildCreditEmailVars({ order: o, schedule, credit_amount: 90, owed_after: 0, reason: "x" })
    )
    expect(cleared.html).toContain("Nothing more to pay")
    expect(cleared.html).not.toContain("A NOTE FROM US")
  })
})

describe("appendOrderMetadata", () => {
  it("appends and keeps every other key", () => {
    const first = appendOrderMetadata({ foo: "bar" }, CREDIT_EMAILS_METADATA_KEY, {
      credit_line_id: "ordcl_1",
      to: "a@b.c",
      sent_at: "t1",
    })
    const second = appendOrderMetadata(first, CREDIT_EMAILS_METADATA_KEY, {
      credit_line_id: "ordcl_2",
      to: "a@b.c",
      sent_at: "t2",
    })
    expect(second.foo).toBe("bar")
    expect(second.credit_emails_sent.map((s: any) => s.credit_line_id)).toEqual(["ordcl_1", "ordcl_2"])
    expect(appendOrderMetadata(null, CREDIT_EMAILS_METADATA_KEY, { credit_line_id: null, to: "x", sent_at: "t" }))
      .toEqual({ credit_emails_sent: [{ credit_line_id: null, to: "x", sent_at: "t" }] })
  })
})
