import {
  billHasAnyPayment,
  billPaidSoFar,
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
