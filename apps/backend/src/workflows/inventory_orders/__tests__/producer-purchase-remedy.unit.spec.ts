/**
 * #2732 S1c-b — the money rules when a producer's purchase fails our check.
 */
import {
  billEffectiveTotal,
  billRefundDue,
  nextBillStatus,
  nextBillStep,
} from "../../../modules/inventory_orders/lib/purchase-bill"
import {
  MAX_REPLACEMENT_TRIES,
  assertBillPaidForReplacement,
  assertCheckNotActedOn,
  assertRefundAllowed,
  assertReplaceable,
  creditForCheck,
  isCheckCredit,
} from "../producer-purchase-remedy"

const paid = (amount: number, kind = "full") => ({ kind, amount, status: "paid" })
const credit = (amount: number, status = "active") => ({ kind: "credit", amount, status })
const refund = (amount: number) => ({ kind: "refund", amount, status: "active" })

describe("#2732 S1c-b bill with credits and refunds", () => {
  const full = { total: 5000, payment_mode: "full" as const }
  const deposit = { total: 5000, payment_mode: "deposit" as const, deposit_pct: 50 }

  it("paid in full, then a 600 credit: nothing more to pay, 600 due back, still paid", () => {
    const adj = [credit(600)]
    expect(billEffectiveTotal(full, adj)).toBe(4400)
    expect(nextBillStep(full, [paid(5000)], adj)).toBeNull()
    expect(billRefundDue(full, [paid(5000)], adj)).toBe(600)
    expect(nextBillStatus(full, [paid(5000)], adj)).toBe("paid")
  })

  it("a recorded refund clears what is due back — and never below 0", () => {
    expect(billRefundDue(full, [paid(5000)], [credit(600), refund(600)])).toBe(0)
    expect(billRefundDue(full, [paid(5000)], [credit(600), refund(200)])).toBe(400)
    // After the refund the producer owes nothing: no new balance is asked.
    expect(nextBillStep(full, [paid(5000)], [credit(600), refund(600)])).toBeNull()
  })

  it("deposit paid, then a 600 credit: the balance shrinks by the credit, nothing due back", () => {
    const pays = [paid(2500, "deposit")]
    expect(nextBillStep(deposit, pays, [credit(600)])).toEqual({ kind: "balance", amount: 1900 })
    expect(billRefundDue(deposit, pays, [credit(600)])).toBe(0)
    expect(nextBillStatus(deposit, pays, [credit(600)])).toBe("deposit_paid")
  })

  it("deposit paid, whole purchase credited back: the balance is gone and the deposit is due back", () => {
    const pays = [paid(2500, "deposit")]
    expect(nextBillStep(deposit, pays, [credit(5000)])).toBeNull()
    expect(billRefundDue(deposit, pays, [credit(5000)])).toBe(2500)
    expect(nextBillStatus(deposit, pays, [credit(5000)])).toBe("paid")
  })

  it("a cancelled credit counts for nothing", () => {
    expect(billRefundDue(full, [paid(5000)], [credit(600, "cancelled")])).toBe(0)
  })

  it("credits never push what is owed below 0", () => {
    expect(billEffectiveTotal(full, [credit(9000)])).toBe(0)
    expect(billRefundDue(full, [paid(5000)], [credit(9000)])).toBe(5000)
  })

  it("no credits: unchanged from S1b", () => {
    expect(nextBillStep(full, [])).toEqual({ kind: "full", amount: 5000 })
    expect(nextBillStatus(full, [])).toBe("awaiting_payment")
    expect(nextBillStatus(full, [paid(5000)])).toBe("paid")
  })
})

describe("#2732 S1c-b credit booked by a check", () => {
  it("partial credit books the credit amount", () => {
    expect(creditForCheck({ result: "failed", outcome: "partial_credit", credit_amount: 600 }, 0, 5000)).toEqual({
      reason: "partial_credit",
      amount: 600,
    })
  })

  it("replace books nothing while tries remain, and the whole purchase on the last try", () => {
    expect(creditForCheck({ result: "failed", outcome: "replace" }, 0, 5000)).toBeNull()
    expect(creditForCheck({ result: "failed", outcome: "replace" }, MAX_REPLACEMENT_TRIES - 1, 5000)).toBeNull()
    expect(creditForCheck({ result: "failed", outcome: "replace" }, MAX_REPLACEMENT_TRIES, 4800.5)).toEqual({
      reason: "replacements_exhausted",
      amount: 4800.5,
    })
  })

  it("a pass books nothing", () => {
    expect(creditForCheck({ result: "passed" }, 2, 5000)).toBeNull()
  })
})

describe("#2732 S1c-b replacement rules", () => {
  const failed = {
    id: "o1",
    buyer_partner_id: "prod",
    bill: { id: "pbill_1" },
    quality_checks: [{ result: "failed", outcome: "replace", created_at: "2026-12-03T10:00:00Z" }],
  }
  const ok = {
    order: failed,
    replacement_id: null,
    returned: false,
    try_number: 0,
    chain_supplier_ids: ["weaver1"],
    new_supplier_id: "weaver2",
    budget: 5000,
    new_total: 4500,
  }

  it("allows another supplier at or under the money held", () => {
    expect(() => assertReplaceable(ok)).not.toThrow()
    expect(() => assertReplaceable({ ...ok, new_total: 5000 })).not.toThrow()
  })

  it("refuses a dearer replacement", () => {
    expect(() => assertReplaceable({ ...ok, new_total: 5000.5 })).toThrow(/more than the 5000/)
  })

  it("refuses a supplier who already failed this purchase", () => {
    expect(() => assertReplaceable({ ...ok, new_supplier_id: "weaver1" })).toThrow(/Choose another supplier/)
  })

  it("stops after two replacements", () => {
    expect(() => assertReplaceable({ ...ok, try_number: 1 })).not.toThrow()
    expect(() => assertReplaceable({ ...ok, try_number: 2 })).toThrow(/money goes back/)
  })

  it("only a failed-with-replace purchase, once", () => {
    const passed = { ...failed, quality_checks: [{ result: "passed", created_at: "2026-12-03T11:00:00Z" }] }
    expect(() => assertReplaceable({ ...ok, order: passed })).toThrow(/failed with "replace"/)
    const credited = {
      ...failed,
      quality_checks: [{ result: "failed", outcome: "partial_credit", credit_amount: 10, created_at: "2026-12-03T11:00:00Z" }],
    }
    expect(() => assertReplaceable({ ...ok, order: credited })).toThrow(/failed with "replace"/)
    expect(() => assertReplaceable({ ...ok, replacement_id: "o2" })).toThrow(/already replaced by o2/)
    expect(() => assertReplaceable({ ...ok, returned: true })).toThrow(/already returned/)
  })

  it("not for our own orders or unpaid ones", () => {
    expect(() => assertReplaceable({ ...ok, order: { ...failed, buyer_partner_id: null } })).toThrow(/producer/)
    expect(() => assertReplaceable({ ...ok, order: { ...failed, bill: null } })).toThrow(/not paid through JYT/)
    expect(() => assertReplaceable({ ...ok, order: null })).toThrow(/not found/)
  })
})

describe("#2732 S1c-b guards", () => {
  it("a new check is refused once the last one was acted on", () => {
    const none = { replacement_id: null, returned: false, credited_and_refunded: false }
    expect(() => assertCheckNotActedOn(none)).not.toThrow()
    expect(() => assertCheckNotActedOn({ ...none, replacement_id: "o2" })).toThrow(/replaced by o2/)
    expect(() => assertCheckNotActedOn({ ...none, returned: true })).toThrow(/already returned/)
    expect(() => assertCheckNotActedOn({ ...none, credited_and_refunded: true })).toThrow(/by hand/)
  })

  it("a refund cannot exceed what is due back", () => {
    expect(() => assertRefundAllowed(600, 600)).not.toThrow()
    expect(() => assertRefundAllowed(600, 600.01)).toThrow(/Only 600/)
    expect(() => assertRefundAllowed(0, 1)).toThrow(/Nothing is due/)
    expect(() => assertRefundAllowed(600, 0)).toThrow(/above 0/)
  })

  it("a replacement is only bought with money the producer has paid in full (2026-12-03)", () => {
    expect(() => assertBillPaidForReplacement("paid")).not.toThrow()
    expect(() => assertBillPaidForReplacement("awaiting_payment")).toThrow(/not paid this bill in full/)
    expect(() => assertBillPaidForReplacement("deposit_paid")).toThrow(/not paid this bill in full/)
    expect(() => assertBillPaidForReplacement(null)).toThrow(/not paid this bill in full/)
  })

  it("only a check's own credits lock a later check — a refunded replacement saving does not (2026-12-03)", () => {
    expect(isCheckCredit("partial_credit")).toBe(true)
    expect(isCheckCredit("replacements_exhausted")).toBe(true)
    expect(isCheckCredit("replacement_cheaper")).toBe(false)
    expect(isCheckCredit("returned_to_producer")).toBe(false)
    expect(isCheckCredit(null)).toBe(false)
  })
})
