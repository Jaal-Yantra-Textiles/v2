import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

const billing = vi.fn()
vi.mock("../../../../hooks/api/partner-billing", () => ({ usePartnerBilling: () => billing() }))

import { MonthlyBills, billMonth, dueDate, offerText } from "./monthly-bills"

const bill = (over: Record<string, any> = {}) => ({
  id: "ptbill_1",
  period_start: "2026-12-01T00:00:00Z",
  period_end: "2027-01-01T00:00:00Z",
  currency_code: "inr",
  status: "open",
  plan_amount: 1000,
  fees_amount: 1500,
  discount_amount: 0,
  deducted_amount: 1800,
  amount_due: 700,
  lines: [
    { type: "plan", label: "Your own payment account, renews 15 Dec", amount: 1000 },
    { type: "fee", label: "15% on order #501", amount: 1500 },
  ],
  pay_url: "https://u.payu.in/abc",
  sent_at: "2027-01-01T03:30:00Z",
  paid_at: null,
  ...over,
})
const offer = (over: Record<string, any> = {}) => ({
  id: "ptboff_1", kind: "free_plan_months", value: 2, remaining: 2, status: "active",
  reason: "10 production runs completed", expires_at: null, ...over,
})

describe("MonthlyBills (#2732)", () => {
  it("shows the month, the lines, what JYT took from what it owed, the amount and a Pay button", () => {
    billing.mockReturnValue({ bills: [bill()], offers: [offer()], isPending: false, isError: false })
    const html = renderToStaticMarkup(<MonthlyBills />)
    expect(html).toContain("December 2026")
    expect(html).toContain("15% on order #501")
    expect(html).toContain("Taken from what JYT owed you")
    expect(html).toContain("https://u.payu.in/abc")
    expect(html).toContain("Due 15 January")
    expect(html).toContain("2 free plan months left")
  })

  it("a paid bill has no Pay button", () => {
    billing.mockReturnValue({
      bills: [bill({ status: "paid", pay_url: null, paid_at: "2027-01-05T00:00:00Z" })],
      offers: [], isPending: false, isError: false,
    })
    const html = renderToStaticMarkup(<MonthlyBills />)
    expect(html).not.toContain("u.payu.in")
    expect(html).toContain("Paid on 5 January")
  })

  it("a partner with no bills and no offers sees nothing", () => {
    billing.mockReturnValue({ bills: [], offers: [], isPending: false, isError: false })
    expect(renderToStaticMarkup(<MonthlyBills />)).toBe("")
  })

  it("words each offer plainly", () => {
    expect(offerText(offer({ remaining: 1 }) as any)).toBe("1 free plan month left")
    expect(offerText(offer({ kind: "fees_percent_off", value: 50, remaining: 3 }) as any)).toBe(
      "50% off the commission on your next 3 bills"
    )
    expect(billMonth("2026-12-01T00:00:00Z")).toBe("December 2026")
    expect(dueDate(null)).toBeNull()
  })
})
