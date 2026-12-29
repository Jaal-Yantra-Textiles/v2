import {
  billHasAnyPayment,
  billPaidByCredit,
  billPaidSoFar,
  billRefundDue,
  billRemainingOwed,
  billSettledSoFar,
  billWaivedSoFar,
  billTotalFromCeilings,
  nextBillStatus,
  nextBillStep,
} from "../purchase-bill"
import { assertOrdersBillable } from "../../../../workflows/inventory_orders/purchase-bill"
import { billPaymentIdFromLinkRef, purchaseBillLinkRef } from "../../../../lib/payments/purchase-bill-payu"

describe("#2732 purchase bill arithmetic", () => {
  it("rounds the bill total once, to whole rupees (PayU cannot take paise)", () => {
    expect(billTotalFromCeilings([5400.4, 0.2])).toBe(5401)
    expect(billTotalFromCeilings([1999.5])).toBe(2000)
  })

  it("full mode asks for everything, then nothing", () => {
    const bill = { total: 5400, payment_mode: "full" as const }
    expect(nextBillStep(bill, [])).toEqual({ kind: "full", amount: 5400 })
    const paid = [{ kind: "full", amount: 5400, status: "paid" }]
    expect(nextBillStep(bill, paid)).toBeNull()
    expect(nextBillStatus(bill, paid)).toBe("paid")
  })

  it("deposit mode asks for the deposit, then exactly the balance", () => {
    const bill = { total: 5401, payment_mode: "deposit" as const, deposit_pct: 50 }
    expect(nextBillStep(bill, [])).toEqual({ kind: "deposit", amount: 2701 })
    const afterDeposit = [{ kind: "deposit", amount: 2701, status: "paid" }]
    expect(nextBillStatus(bill, afterDeposit)).toBe("deposit_paid")
    expect(nextBillStep(bill, afterDeposit)).toEqual({ kind: "balance", amount: 2700 })
    const all = [...afterDeposit, { kind: "balance", amount: 2700, status: "paid" }]
    expect(nextBillStep(bill, all)).toBeNull()
    expect(nextBillStatus(bill, all)).toBe("paid")
  })

  it("pending and cancelled payments are not money", () => {
    const pays = [
      { kind: "full", amount: 100, status: "pending" },
      { kind: "full", amount: 100, status: "cancelled" },
    ]
    expect(billPaidSoFar(pays)).toBe(0)
    expect(billHasAnyPayment(pays)).toBe(false)
    expect(nextBillStatus({ total: 100, payment_mode: "full" }, pays)).toBe("awaiting_payment")
  })

  it("a cancelled bill asks for nothing", () => {
    expect(nextBillStep({ total: 100, payment_mode: "full", status: "cancelled" }, [])).toBeNull()
  })
})

describe("#2732 assertOrdersBillable", () => {
  const order = (over: any = {}) => ({
    id: "o1",
    status: "Pending",
    buyer_partner_id: "buyer",
    supplier_partner_id: "sup",
    currency_code: "inr",
    total_price: 100,
    bill: null,
    ...over,
  })

  it("accepts the buyer's own pending INR purchases with no bill", () => {
    expect(assertOrdersBillable("buyer", ["o1"], [order()])).toEqual({ reuse_bill_id: null, currency_code: "inr" })
  })

  it("someone else's purchase reads as not found", () => {
    expect(() => assertOrdersBillable("buyer", ["o1"], [order({ buyer_partner_id: "other" })])).toThrow(/not found/)
    expect(() => assertOrdersBillable("buyer", ["missing"], [])).toThrow(/not found/)
  })

  it("refuses purchases already sent, and non-INR", () => {
    expect(() => assertOrdersBillable("buyer", ["o1"], [order({ status: "Processing" })])).toThrow(/waiting for payment/)
    expect(() => assertOrdersBillable("buyer", ["o1"], [order({ currency_code: "eur" })])).toThrow(/INR/)
  })

  it("reuses a bill all chosen purchases are on; refuses a mix", () => {
    expect(assertOrdersBillable("buyer", ["o1"], [order({ bill: { id: "pbill_1" } })]).reuse_bill_id).toBe("pbill_1")
    expect(() =>
      assertOrdersBillable("buyer", ["o1", "o2"], [order({ bill: { id: "pbill_1" } }), order({ id: "o2" })])
    ).toThrow(/another bill/)
  })
})

describe("#2732 purchase-bill link reference", () => {
  it("round-trips and ignores other links", () => {
    expect(billPaymentIdFromLinkRef(purchaseBillLinkRef("pbpay_1"))).toBe("pbpay_1")
    expect(billPaymentIdFromLinkRef("balance:ps_1")).toBeNull()
    expect(billPaymentIdFromLinkRef("cart_1")).toBeNull()
    expect(billPaymentIdFromLinkRef("pbill:")).toBeNull()
  })
})

describe("a waived bill step (founder 2026-12-23)", () => {
  const bill = { total: 9600, payment_mode: "deposit" as const, deposit_pct: 50 }
  const waivedDeposit = { kind: "deposit", amount: 4800, status: "waived" }

  it("is not money, but it is settled", () => {
    expect(billPaidSoFar([waivedDeposit])).toBe(0)
    expect(billWaivedSoFar([waivedDeposit])).toBe(4800)
    expect(billSettledSoFar([waivedDeposit, { kind: "balance", amount: 100, status: "paid" }])).toBe(4900)
  })

  it("moves a deposit bill along like a payment: work goes out, then the balance is asked", () => {
    expect(billHasAnyPayment([waivedDeposit])).toBe(true)
    expect(nextBillStatus(bill, [waivedDeposit])).toBe("deposit_paid")
    expect(nextBillStep(bill, [waivedDeposit])).toEqual({ kind: "balance", amount: 4800 })
  })

  it("a bill waived in full is done and asks for nothing", () => {
    const all = [waivedDeposit, { kind: "balance", amount: 4800, status: "waived" }]
    expect(nextBillStep(bill, all)).toBeNull()
    expect(nextBillStatus(bill, all)).toBe("paid")
    const full = { total: 5400, payment_mode: "full" as const }
    expect(nextBillStatus(full, [{ kind: "full", amount: 5400, status: "waived" }])).toBe("paid")
  })

  it("is NEVER refunded: a job credited back after a waiver owes the producer nothing", () => {
    const credit = [{ kind: "credit", amount: 9600, status: "active" }]
    expect(billRefundDue(bill, [waivedDeposit], credit)).toBe(0)
    expect(billRefundDue(bill, [waivedDeposit, { kind: "balance", amount: 4800, status: "waived" }], credit)).toBe(0)
  })

  it("a CANCELLED bill owes nothing: everything paid on it is due back (it read 0 before)", () => {
    const full = { total: 4800, payment_mode: "full" as const, status: "cancelled" }
    expect(billRefundDue(full, [{ kind: "full", amount: 4800, status: "paid" }], [])).toBe(4800)
    // Less what was already sent back.
    expect(billRefundDue(full, [{ kind: "full", amount: 4800, status: "paid" }], [{ kind: "refund", amount: 1800, status: "active" }])).toBe(3000)
    // A waiver is not money: nothing to send back.
    expect(billRefundDue(full, [{ kind: "full", amount: 4800, status: "waived" }], [])).toBe(0)
  })

  it("refunds only the money that really came in", () => {
    const paidBalance = { kind: "balance", amount: 4800, status: "paid" }
    // Everything credited back: the 4,800 they paid returns, the waived 4,800 does not.
    expect(billRefundDue(bill, [waivedDeposit, paidBalance], [{ kind: "credit", amount: 9600, status: "active" }])).toBe(4800)
    // A 3,000 credit: 6,600 owed, 4,800 of it waived, so 1,800 had to be money; they paid 4,800.
    expect(billRefundDue(bill, [waivedDeposit, paidBalance], [{ kind: "credit", amount: 3000, status: "active" }])).toBe(3000)
    // With no waiver the old answer is unchanged.
    expect(billRefundDue(bill, [{ kind: "deposit", amount: 4800, status: "paid" }], [{ kind: "credit", amount: 9600, status: "active" }])).toBe(4800)
  })

  it("a credit after a waived deposit lowers the balance, never below nothing", () => {
    expect(nextBillStep(bill, [waivedDeposit], [{ kind: "credit", amount: 3000, status: "active" }])).toEqual({ kind: "balance", amount: 1800 })
    expect(nextBillStep(bill, [waivedDeposit], [{ kind: "credit", amount: 6000, status: "active" }])).toBeNull()
  })

  it("the whole bill waived at the start in one row: settled, nothing asked, nothing owed back", () => {
    expect(billRemainingOwed(bill, [])).toBe(9600)
    const whole = [{ kind: "full", amount: 9600, status: "waived" }]
    expect(billRemainingOwed(bill, whole)).toBe(0)
    expect(nextBillStep(bill, whole)).toBeNull()
    expect(nextBillStatus(bill, whole)).toBe("paid")
    expect(billHasAnyPayment(whole)).toBe(true)
    expect(billRefundDue(bill, whole, [{ kind: "credit", amount: 9600, status: "active" }])).toBe(0)
    // What is left after a paid deposit and a credit.
    expect(billRemainingOwed(bill, [{ kind: "deposit", amount: 4800, status: "paid" }], [{ kind: "credit", amount: 1000, status: "active" }])).toBe(3800)
    expect(billRemainingOwed({ ...bill, status: "cancelled" }, [])).toBe(0)
  })

  it("a cancelled or pending row waives nothing", () => {
    expect(billWaivedSoFar([{ kind: "deposit", amount: 4800, status: "cancelled" }, { kind: "deposit", amount: 4800, status: "pending" }])).toBe(0)
  })

  describe("founder 2026-12-28 — a bill paid by transit-loss credit", () => {
    const bill = { total: 800, payment_mode: "full" as const, status: "awaiting_payment" }
    const credit = (amount: number, extra: Record<string, any> = {}) => ({
      kind: "credit",
      reason: "transit_loss_credit",
      amount,
      status: "active",
      ...extra,
    })

    it("covered in full: paid, nothing asked, the job may go", () => {
      expect(nextBillStep(bill, [], [credit(800)])).toBeNull()
      expect(nextBillStatus(bill, [], [credit(800)])).toBe("paid")
      expect(billPaidByCredit(bill, [], [credit(800)])).toBe(true)
    })

    it("partly covered: waits for only the remainder, not paid by credit", () => {
      const big = { ...bill, total: 1600 }
      expect(nextBillStep(big, [], [credit(800)])).toEqual({ kind: "full", amount: 800 })
      expect(nextBillStatus(big, [], [credit(800)])).toBe("awaiting_payment")
      expect(billPaidByCredit(big, [], [credit(800)])).toBe(false)
    })

    it("a withdrawn credit, another kind of credit, or a cancelled bill is not paid by credit", () => {
      expect(nextBillStatus(bill, [], [credit(800, { status: "cancelled" })])).toBe("awaiting_payment")
      expect(billPaidByCredit(bill, [], [credit(800, { reason: "partial_credit" })])).toBe(false)
      expect(nextBillStatus(bill, [], [credit(800, { reason: "partial_credit" })])).toBe("awaiting_payment")
      expect(nextBillStatus({ ...bill, status: "cancelled" }, [], [credit(800)])).toBe("cancelled")
    })

    it("credit plus money that together cover it: paid", () => {
      const big = { ...bill, total: 1600 }
      expect(nextBillStatus(big, [{ kind: "full", amount: 800, status: "paid" }], [credit(800)])).toBe("paid")
    })
  })
})

describe("a purchase cancelled before payment", () => {
  const off = [{ kind: "credit", status: "active", amount: 4000, reason: "purchase_cancelled", inventory_order_id: "o1" }]

  it("the deposit is a share of what is left, not of the old total", () => {
    const bill = { total: 6000, payment_mode: "deposit" as const, deposit_pct: 50 }
    expect(nextBillStep(bill, [], off)).toEqual({ kind: "deposit", amount: 1000 })
    // Any other credit leaves the agreed deposit alone, as before.
    expect(nextBillStep(bill, [], [{ ...off[0], amount: 1000, reason: "partial_credit" }])).toEqual({ kind: "deposit", amount: 3000 })
  })

  it("a cancelled credit row counts for nothing", () => {
    const bill = { total: 6000, payment_mode: "deposit" as const, deposit_pct: 50 }
    expect(nextBillStep(bill, [], [{ ...off[0], status: "cancelled" }])).toEqual({ kind: "deposit", amount: 3000 })
  })
})
