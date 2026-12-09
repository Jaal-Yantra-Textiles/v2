import * as Handlebars from "handlebars"

import {
  BILL_TEMPLATE,
  billEmailData,
  billStage,
  partnerBillIdFromLinkRef,
  partnerBillLinkRef,
} from "../partner-bill-payment"
import { billPaymentIdFromLinkRef } from "../payments/purchase-bill-payu"
import { renewalReminderStage } from "../partner-plan-renewal-email"

const DAY = 24 * 60 * 60 * 1000
const sent = new Date("2027-01-01T03:30:00Z")
const at = (days: number) => new Date(sent.getTime() + days * DAY)

const bill = (over: any = {}) => ({
  id: "ptbill_1",
  status: "open",
  period_start: "2026-12-01T00:00:00Z",
  plan_amount: 1000,
  fees_amount: 1500,
  discount_amount: 0,
  deducted_amount: 300,
  amount_due: 2200,
  sent_at: sent.toISOString(),
  payment_url: "https://u.payu.in/abc",
  lines: [
    { type: "plan", label: "Your own payment account, renews 15 Dec", amount: 1000 },
    { type: "fee", label: "15% on order #501", amount: 1500 },
  ],
  ...over,
})

describe("partner bill payment (#2732 PR B)", () => {
  it("the link ref round-trips and is never read as a purchase-bill link", () => {
    const ref = partnerBillLinkRef("ptbill_1")
    expect(partnerBillIdFromLinkRef(ref)).toBe("ptbill_1")
    expect(billPaymentIdFromLinkRef(ref)).toBeNull()
    expect(partnerBillIdFromLinkRef("pbill:pbpay_1")).toBeNull()
    expect(partnerBillIdFromLinkRef("cart_123")).toBeNull()
  })

  it("issued → reminder at 10 days → overdue at 14 → ended at 21", () => {
    expect(billStage(bill({ sent_at: null }), sent)).toBe("issued")
    expect(billStage(bill(), at(9))).toBeNull()
    expect(billStage(bill(), at(10))).toBe("reminder")
    expect(billStage(bill(), at(14))).toBe("overdue")
    expect(billStage(bill(), at(21))).toBe("ended")
  })

  it("a paid bill is chased no more; one paid on creation gets a statement once", () => {
    expect(billStage(bill({ status: "paid" }), at(30))).toBeNull()
    expect(billStage(bill({ status: "paid", sent_at: null, amount_due: 0 }), sent)).toBe("paid_statement")
    expect(billStage(bill({ status: "void" }), at(30))).toBeNull()
  })

  it("the email shows the lines, the deduction, the amount and the due date", () => {
    const data = billEmailData(bill(), "issued", { first_name: "Asha" }, "https://partner.jaalyantra.com")
    const subject = Handlebars.compile(BILL_TEMPLATE.subject)(data)
    const html = Handlebars.compile(BILL_TEMPLATE.html_content)(data)
    expect(subject).toBe("Your JYT bill for December 2026: ₹2,200.00")
    expect(html).toContain("15% on order #501")
    expect(html).toContain("Taken from what JYT owes you")
    expect(html).toContain("https://u.payu.in/abc")
    expect(html).toContain("15 January 2027")
  })

  it("a statement has no pay button", () => {
    const data = billEmailData(bill({ status: "paid", amount_due: 0, payment_url: null }), "paid_statement", {}, "https://p")
    const html = Handlebars.compile(BILL_TEMPLATE.html_content)(data)
    expect(Handlebars.compile(BILL_TEMPLATE.subject)(data)).toMatch(/nothing to pay/)
    expect(html).not.toContain("Pay ₹")
  })

  it("a plan on the monthly bill gets no 'your month ended' reminder; plain plans still do", () => {
    const sub = { status: "past_due", current_period_end: "2027-01-10T00:00:00Z", plan: { price: 1000 } }
    const now = new Date("2027-01-12T00:00:00Z")
    expect(renewalReminderStage(sub, now)).toBe("due")
    expect(renewalReminderStage({ ...sub, metadata: { billing: "monthly_bill" } }, now)).toBeNull()
    expect(
      renewalReminderStage(
        { ...sub, status: "active", current_period_end: "2027-01-14T00:00:00Z", metadata: { billing: "monthly_bill" } },
        now
      )
    ).toBe("upcoming")
  })
})
