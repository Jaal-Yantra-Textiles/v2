import { describe, expect, it } from "vitest"

import { paymentLinkNotice } from "../payment-link-notice"

const order = (owed: number, payment_collections: unknown[], status = "pending") =>
  ({ status, summary: { pending_difference: owed }, payment_collections }) as any

const failed = { status: "canceled", metadata: { payment_link_replaced: { new_link: "not_sent" } } }

describe("what the partner is told about a payment link after an edit", () => {
  it("says nothing on an ordinary order, or when the new link went out", () => {
    expect(paymentLinkNotice(order(100, [{ status: "not_paid", metadata: null }]))).toBeNull()
    expect(
      paymentLinkNotice(
        order(100, [
          { status: "canceled", metadata: { payment_link_replaced: { new_link: "sent" } } },
          { status: "not_paid", metadata: { payment_link: { emailed: true } } },
        ])
      )
    ).toBeNull()
  })

  it("says when the new link was not sent, until one is", () => {
    const unsent = { status: "not_paid", metadata: { payment_link: { emailed: false } } }
    expect(paymentLinkNotice(order(100, [failed, unsent]))).toEqual({ kind: "not_sent", owed: 100 })
    expect(
      paymentLinkNotice(order(100, [failed, { status: "not_paid", metadata: { payment_link: { emailed: true } } }]))
    ).toBeNull()
    expect(paymentLinkNotice(order(0, [failed]))).toBeNull()
    expect(paymentLinkNotice(order(100, [failed], "canceled"))).toBeNull()
  })

  it("says what is still owed, or overpaid, after money lands on the old link", () => {
    const late = { status: "completed", metadata: { payment_link_late: { amount: 60 } } }
    expect(paymentLinkNotice(order(40, [late]))).toEqual({ kind: "late", paid: 60, owed: 40 })
    expect(paymentLinkNotice(order(-20, [late]))).toEqual({ kind: "late", paid: 60, owed: -20 })
    expect(paymentLinkNotice(order(0, [late]))).toBeNull()
  })

  describe("a paid order that now costs more", () => {
    const paid = { status: "completed", payments: [{ captured_at: "2026-12-01" }] }
    const rest = (metadata: unknown = null) => ({ status: "not_paid", metadata })
    const withPaid = (owed: number, collections: unknown[], status?: string) => {
      const o = order(owed, collections, status)
      return { ...o, summary: { ...o.summary, paid_total: 2000 } }
    }

    it("says what is still to pay, until a link is out", () => {
      expect(paymentLinkNotice(withPaid(1000, [paid, rest()]))).toEqual({ kind: "to_pay", paid: 2000, owed: 1000 })
      const failedSend = { payment_link: { emailed: false, error: "no template" } }
      expect(paymentLinkNotice(withPaid(1000, [paid, rest(failedSend)]))?.kind).toBe("to_pay")
      for (const emailed of [true, false]) {
        expect(paymentLinkNotice(withPaid(1000, [paid, rest({ payment_link: { emailed } })]))).toBeNull()
      }
    })

    it("says nothing when nothing is owed, nothing was paid yet, cash is still to come, or it is cancelled", () => {
      expect(paymentLinkNotice(withPaid(0, [paid]))).toBeNull()
      expect(paymentLinkNotice(withPaid(-50, [paid]))).toBeNull()
      expect(paymentLinkNotice(withPaid(1000, [rest()]))).toBeNull()
      expect(paymentLinkNotice(withPaid(1000, [paid, { status: "authorized", payments: [{ captured_at: null }] }]))).toBeNull()
      expect(paymentLinkNotice(withPaid(1000, [paid, rest()], "canceled"))).toBeNull()
    })
  })
})
