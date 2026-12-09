import React from "react"
import { renderToStaticMarkup } from "react-dom/server"

/**
 * #2732 — the partner's monthly bills + offers panel. Pins that the bill's own
 * stored figures and lines reach the screen, that a load failure never reads
 * as "no bills", and how offers are described.
 */

const mockBilling = jest.fn()
const mutation = { mutateAsync: jest.fn(), isPending: false }
jest.mock("../../../hooks/api/partner-billing", () => ({
  usePartnerBilling: (...args: any[]) => mockBilling(...args),
  useSendPartnerBill: () => mutation,
  useMarkPartnerBillPaid: () => mutation,
  useGrantPartnerBillingOffer: () => mutation,
  useCancelPartnerBillingOffer: () => mutation,
}))
;(globalThis as any).React = React

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PartnerBillingSection, describeOffer, billMonth } = require("../partner-billing-section")

const bill = (over: Record<string, any> = {}) => ({
  id: "ptbill_1",
  partner_id: "p1",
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
  payment_url: "https://u.payu.in/abc",
  payment_reference: null,
  sent_at: "2027-01-01T03:30:00Z",
  paid_at: null,
  metadata: null,
  ...over,
})

const offer = (over: Record<string, any> = {}) => ({
  id: "ptboff_1",
  kind: "free_plan_months",
  value: 2,
  remaining: 1,
  status: "active",
  reason: "10 production runs",
  source: "visual_flow",
  expires_at: null,
  created_at: "2026-12-09T00:00:00Z",
  ...over,
})

const render = () => renderToStaticMarkup(React.createElement(PartnerBillingSection, { partnerId: "p1" }))

describe("PartnerBillingSection (#2732)", () => {
  it("shows the month, the stored lines, the deduction, what is left to pay and the PayU link", () => {
    mockBilling.mockReturnValue({ bills: [bill()], offers: [offer()], isLoading: false, isError: false })
    const html = render()
    expect(html).toContain("December 2026")
    expect(html).toContain("15% on order #501")
    expect(html).toContain("Taken from what JYT owes them")
    expect(html).toContain("₹700.00")
    expect(html).toContain("₹2,500.00")
    expect(html).toContain("https://u.payu.in/abc")
    expect(html).toContain("Paid by bank")
    expect(html).toContain("2 free plan months (1 left)")
    expect(html).toContain("from visual_flow")
  })

  it("a paid bill offers no 'paid by bank' and shows its reference", () => {
    mockBilling.mockReturnValue({
      bills: [bill({ status: "paid", paid_at: "2027-01-03T00:00:00Z", payment_reference: "UTR123" })],
      offers: [],
      isLoading: false,
      isError: false,
    })
    const html = render()
    expect(html).not.toContain("Paid by bank")
    expect(html).toContain("ref UTR123")
  })

  it("a failed load never reads as 'no bills'", () => {
    mockBilling.mockReturnValue({ bills: undefined, offers: undefined, isLoading: false, isError: true })
    const html = render()
    expect(html).toContain("Could not load")
    expect(html).not.toContain("No bills yet")
  })

  it("describes each kind of offer in plain words", () => {
    expect(describeOffer(offer({ value: 1, remaining: 1 }))).toBe("1 free plan month (1 left)")
    expect(describeOffer(offer({ kind: "fees_percent_off", value: 50, remaining: 3 }))).toBe("50% off the commission for 3 more bills")
    expect(describeOffer(offer({ kind: "fees_percent_off", value: 50, remaining: null }))).toBe("50% off the commission")
    expect(describeOffer(offer({ kind: "fixed_off", value: 500 }))).toBe("₹500.00 off the next bill")
    expect(billMonth("2026-12-01T00:00:00Z")).toBe("December 2026")
  })
})
