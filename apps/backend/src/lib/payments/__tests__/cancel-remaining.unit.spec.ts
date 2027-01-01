import { planCancelRemaining } from "../cancel-remaining"

// #5016 as it stood on 2026-12-06: ₹800 deposit paid, ₹7,600 balance never
// raised, order already edited down to the one apron that was made.
const cherry = {
  id: "ps_149",
  currency_code: "inr",
  total_due: 8400,
  deposit_amount: 800,
  deposit_status: "paid",
  balance_amount: 7600,
  balance_status: "not_due",
}

describe("planCancelRemaining", () => {
  it("stops an unraised balance and keeps the paid deposit", () => {
    expect(
      planCancelRemaining({
        schedule: cherry,
        reason: " fabric not as expected ",
        order_outstanding: 0,
        latest_approval_status: "cancel_requested",
      })
    ).toEqual({
      ok: true,
      schedule_id: "ps_149",
      currency_code: "inr",
      balance_stopped: 7600,
      kept_paid: 800,
      warnings: [],
    })
  })

  it("warns when the order itself still shows money owed", () => {
    const plan = planCancelRemaining({ schedule: cherry, reason: "x", order_outstanding: 7600 })
    expect(plan.ok && plan.warnings[0]).toMatch(/still shows 7600.00 outstanding/)
  })

  it("warns when the buyer's latest answer was not a cancel request", () => {
    const plan = planCancelRemaining({
      schedule: cherry,
      reason: "x",
      latest_approval_status: "rejected",
    })
    expect(plan.ok && plan.warnings[0]).toMatch(/"rejected"/)
  })

  it.each([
    [null, "no_schedule"],
    [{ ...cherry, balance_status: "waived" }, "already_waived"],
    [{ ...cherry, balance_status: "paid" }, "balance_paid"],
    // A live pay link: PayU settles only a `due` balance, so a waiver would
    // swallow a payment.
    [{ ...cherry, balance_status: "due", balance_link_ref: "pl_1" }, "balance_raised"],
    [{ ...cherry, deposit_status: "pending" }, "deposit_unpaid"],
  ])("refuses %p with %s", (schedule, code) => {
    expect(planCancelRemaining({ schedule: schedule as any, reason: "x" })).toMatchObject({
      ok: false,
      code,
    })
  })

  it.each(["", "   ", undefined, null])("needs a reason (%p)", (reason) => {
    expect(planCancelRemaining({ schedule: cherry, reason })).toMatchObject({
      ok: false,
      code: "reason_required",
    })
  })

  it("stops a balance whose earlier raise failed", () => {
    expect(
      planCancelRemaining({ schedule: { ...cherry, balance_status: "failed" }, reason: "x" })
    ).toMatchObject({ ok: true, balance_stopped: 7600 })
  })
})
