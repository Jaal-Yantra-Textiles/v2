import { describe, expect, it } from "vitest"

import type { PartnerCredit, PartnerFee } from "../../hooks/api/partner-money-ledger"
import { askPaymentState } from "../ask-payment"
import { bpsLabel, feeParts, openCreditTotals } from "../partner-money-ledger"

describe("askPaymentState", () => {
  it("starts at the server's figure, not the order total", () => {
    expect(askPaymentState({ total_price: 1000, ask_payment: { allowed_now: 400, used: 100, reason: null } })).toMatchObject({
      max: 400, used: 100, prefill: "400",
    })
  })
  it("keeps nothing-allowed apart from no-limit", () => {
    expect(askPaymentState({ total_price: 1000, ask_payment: { allowed_now: 0, used: 1000, reason: "settled" } })).toMatchObject({
      max: 0, reason: "settled", prefill: "0",
    })
    expect(askPaymentState({ total_price: 1000, ask_payment: null })).toMatchObject({ max: null, prefill: "1000" })
    expect(askPaymentState(undefined)).toMatchObject({ max: null, prefill: "" })
  })
})

describe("openCreditTotals", () => {
  const credit = (amount: number | string, status: PartnerCredit["status"], currency_code = "inr") =>
    ({ id: "c", amount, status, currency_code, created_at: "2026-12-01" }) as PartnerCredit
  it("adds open credits only, one figure per currency", () => {
    expect(
      openCreditTotals([credit("100.10", "Open"), credit(200.2, "Open"), credit(50, "Applied"), credit(9, "Cancelled"), credit(5, "Open", "AUD")])
    ).toEqual([
      { currency: "inr", amount: 300.3 },
      { currency: "aud", amount: 5 },
    ])
  })
  it("has no total when nothing is open", () => {
    expect(openCreditTotals([credit(50, "Applied")])).toEqual([])
  })
})

describe("feeParts", () => {
  const fee = (extra: Partial<PartnerFee>) =>
    ({ fee_type: "commission", fee_basis: "percentage", fee_rate: 200, fee_amount: 20, ...extra }) as PartnerFee
  it("labels rates", () => {
    expect([bpsLabel(200), bpsLabel(250), bpsLabel(1500)]).toEqual(["2%", "2.5%", "15%"])
  })
  it("splits a retail fee and leaves out a part that was not charged", () => {
    const split = { fee_type: "retail_split", fee_rate: 1700, payment_gateway_bps: 200, payment_gateway_amount: "20", commission_bps: 1500 } as const
    expect(feeParts(fee({ ...split, commission_amount: 150 }))).toEqual([
      { kind: "gateway", rate: "2%", amount: 20 },
      { kind: "commission", rate: "15%", amount: 150 },
    ])
    expect(feeParts(fee({ ...split, commission_amount: 0 })).map((p) => p.kind)).toEqual(["gateway"])
  })
  it("a flat fee shows no percentage", () => {
    expect(feeParts(fee({ fee_basis: "flat", fee_rate: 25, fee_amount: 25 }))).toEqual([{ kind: "commission", rate: null, amount: 25 }])
  })
})
