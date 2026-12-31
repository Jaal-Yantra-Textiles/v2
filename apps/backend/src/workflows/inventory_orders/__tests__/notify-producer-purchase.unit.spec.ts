import {
  composeProducerPurchaseNotice,
  formatAmount,
  materialsSummary,
} from "../../../lib/notifications/producer-purchase-notices"
import { noticeForQualityCheck } from "../notify-producer-purchase"

const ctx = { order_id: "inv_order_1", materials: "Khadi 64", currency_code: "inr" }

describe("noticeForQualityCheck (which notice a saved check sends)", () => {
  it("a pass tells the producer it passed", () => {
    expect(noticeForQualityCheck({ check_id: "qc1", result: "passed" })).toEqual({ kind: "qc_passed", check_id: "qc1" })
  })

  it("a fail with replace says we are replacing it", () => {
    expect(
      noticeForQualityCheck({ check_id: "qc1", result: "failed", outcome: "replace", notes: "holes" })
    ).toEqual({ kind: "qc_failed_replace", check_id: "qc1", notes: "holes" })
  })

  it("a partial credit carries the booked amount", () => {
    expect(
      noticeForQualityCheck({
        check_id: "qc1",
        result: "failed",
        outcome: "partial_credit",
        credit_amount: 500,
        credit: { id: "adj1", reason: "partial_credit", amount: 450 },
      })
    ).toEqual({ kind: "qc_failed_partial_credit", check_id: "qc1", notes: null, amount: 450 })
  })

  it("a third failure that books replacements_exhausted is money back, not another replacement", () => {
    expect(
      noticeForQualityCheck({
        check_id: "qc3",
        result: "failed",
        outcome: "replace",
        credit: { id: "adj9", reason: "replacements_exhausted", amount: 42000 },
      })
    ).toEqual({ kind: "money_back", credit_id: "adj9", notes: null, amount: 42000 })
  })
})

describe("composeProducerPurchaseNotice (the words)", () => {
  it("money back states the amount in rupees", () => {
    const n = composeProducerPurchaseNotice({ kind: "money_back", credit_id: "adj9", notes: null, amount: 42000 }, ctx)
    expect(n.whatsapp).toContain(formatAmount(42000, "inr"))
    expect(n.key).toBe("producer_purchase_money_back:adj9")
  })

  it("a failed check includes what we found and promises no extra payment", () => {
    const n = composeProducerPurchaseNotice({ kind: "qc_failed_replace", check_id: "qc1", notes: "holes in 3 m" }, ctx)
    expect(n.whatsapp).toContain("holes in 3 m")
    expect(n.whatsapp).toContain("You pay nothing more")
  })

  it("every QC outcome for one check shares one key, so a retry cannot send twice", () => {
    const a = composeProducerPurchaseNotice({ kind: "qc_passed", check_id: "qc1" }, ctx)
    const b = composeProducerPurchaseNotice({ kind: "qc_failed_replace", check_id: "qc1", notes: null }, ctx)
    expect(a.key).toBe(b.key)
  })

  it("a replacement names the supplier and the try", () => {
    const n = composeProducerPurchaseNotice(
      { kind: "replacement_ordered", replacement_id: "inv_order_2", supplier_name: "Devnath Handloom", try_number: 2 },
      ctx
    )
    expect(n.whatsapp).toContain("from Devnath Handloom")
    expect(n.whatsapp).toContain("try 2 of 2")
  })
})

describe("materialsSummary", () => {
  it("lists up to three lines, then counts the rest", () => {
    expect(
      materialsSummary([
        { material_name: "Khadi", quantity: 64 },
        { material_name: "Silk", quantity: 20 },
        { material_name: "Linen", quantity: 5 },
        { material_name: "Wool", quantity: 1 },
      ])
    ).toBe("Khadi 64, Silk 20, Linen 5 and 1 more")
  })

  it("skips lines with no name and is empty for none", () => {
    expect(materialsSummary([{ material_name: null, quantity: 3 }])).toBe("")
  })
})
