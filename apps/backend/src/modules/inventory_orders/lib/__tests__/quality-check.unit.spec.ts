import { latestQualityCheck, qualityGate } from "../quality-check"
import { orderBillableLimit } from "../payment-terms"
import { assertQualityCheck } from "../../../../workflows/inventory_orders/record-quality-check"

/** Everything / nothing / part of ₹1,000 of goods arrived. */
const FULL = { received_quantity: 5, total: 1000, fully_received: true, has_receipt: true, ordered_value: 1000, received_of_ordered: 1000 }
const NONE = { received_quantity: 0, total: 0, fully_received: false, has_receipt: false, ordered_value: 1000, received_of_ordered: 0 }
const PART = { received_quantity: 2, total: 400, fully_received: false, has_receipt: true, ordered_value: 1000, received_of_ordered: 400 }

const producerOrder = (checks: any[] = []) => ({
  total_price: 1000,
  buyer_partner_id: "p_buyer",
  payment_terms: "on_receipt",
  quality_checks: checks,
})

describe("#2732 S1c supplier billing on a producer's purchase", () => {
  it("our own orders are untouched: received = whole ceiling, advance still works", () => {
    expect(orderBillableLimit({ total_price: 1000, payment_terms: "on_receipt" }, FULL)).toEqual({ limit: 1000, basis: "received", advance_percent: 0 })
    expect(orderBillableLimit({ total_price: 1000, payment_terms: "advance", advance_percent: 30 }, NONE).basis).toBe("advance")
  })

  it("nothing is billable before the goods arrive, even if a check passed on photos", () => {
    const passed = producerOrder([{ result: "passed", created_at: "2026-12-03T10:00:00Z" }])
    expect(orderBillableLimit(passed, NONE)).toEqual({ limit: 0, basis: "awaiting_receipt", advance_percent: 0 })
  })

  it("received but not checked: nothing billable", () => {
    expect(orderBillableLimit(producerOrder(), FULL)).toMatchObject({ limit: 0, basis: "awaiting_quality_check" })
  })

  it("an advance on a producer purchase is ignored — the money waits for our check", () => {
    const o = { ...producerOrder(), payment_terms: "advance", advance_percent: 50 }
    expect(orderBillableLimit(o, NONE).limit).toBe(0)
  })

  it("passed → the whole ceiling; partial credit → ceiling less the credit; replace → nothing", () => {
    expect(orderBillableLimit(producerOrder([{ result: "passed" }]), FULL)).toMatchObject({ limit: 1000, basis: "quality_passed" })
    expect(
      orderBillableLimit(producerOrder([{ result: "failed", outcome: "partial_credit", credit_amount: 150 }]), FULL)
    ).toMatchObject({ limit: 850, basis: "quality_partial_credit" })
    expect(orderBillableLimit(producerOrder([{ result: "failed", outcome: "replace" }]), FULL)).toMatchObject({
      limit: 0,
      basis: "quality_failed",
    })
  })

  it("a passed check on part of the goods allows that part, not the order (#1712)", () => {
    expect(orderBillableLimit(producerOrder([{ result: "passed" }]), PART)).toMatchObject({ limit: 400, basis: "quality_passed" })
    // Whichever is lower: the credit (1000 − 700) or what arrived (400).
    expect(
      orderBillableLimit(producerOrder([{ result: "failed", outcome: "partial_credit", credit_amount: 700 }]), PART)
    ).toMatchObject({ limit: 300 })
  })

  it("the LATEST check decides — a pass after a fail unlocks, a fail after a pass locks", () => {
    const failThenPass = [
      { result: "failed", outcome: "replace", created_at: "2026-12-01T00:00:00Z" },
      { result: "passed", created_at: "2026-12-02T00:00:00Z" },
    ]
    expect(qualityGate(producerOrder(failThenPass), 1000)).toMatchObject({ limit: 1000 })
    expect(qualityGate(producerOrder([...failThenPass].reverse().map((c, i) => ({ ...c, created_at: i ? "2026-12-03T00:00:00Z" : "2026-12-01T00:00:00Z" }))), 1000)).toMatchObject({ limit: 0 })
    expect(latestQualityCheck([])).toBeNull()
  })

  it("a credit can never make the limit negative", () => {
    expect(qualityGate(producerOrder([{ result: "failed", outcome: "partial_credit", credit_amount: 5000 }]), 1000)).toMatchObject({ limit: 0 })
  })
})

describe("#2732 S1c assertQualityCheck", () => {
  const order = { id: "o1", buyer_partner_id: "p", status: "Shipped" }
  const input = (over: any = {}) => ({ inventory_order_id: "o1", result: "failed", outcome: "replace", notes: "holes", ...over })

  it("refuses our own orders and cancelled ones", () => {
    expect(() => assertQualityCheck({ ...order, buyer_partner_id: null }, 1000, input())).toThrow(/producer partner/)
    expect(() => assertQualityCheck({ ...order, status: "Cancelled" }, 1000, input())).toThrow(/cancelled/)
  })

  it("refuses a purchase still Pending — unpaid, never sent, nothing to check (2026-12-03)", () => {
    expect(() => assertQualityCheck({ ...order, status: "Pending" }, 1000, input())).toThrow(/not gone to the supplier/)
    expect(() => assertQualityCheck({ ...order, status: "Pending" }, 1000, input({ result: "passed", outcome: undefined }))).toThrow(
      /not gone to the supplier/
    )
    expect(() => assertQualityCheck({ ...order, status: "Processing" }, 1000, input())).not.toThrow()
  })

  it("a fail needs an outcome and notes; a pass carries neither outcome nor credit", () => {
    expect(() => assertQualityCheck(order, 1000, input({ outcome: undefined }))).toThrow(/outcome/)
    expect(() => assertQualityCheck(order, 1000, input({ notes: " " }))).toThrow(/what failed/)
    expect(() => assertQualityCheck(order, 1000, input({ result: "passed", outcome: "replace" }))).toThrow(/passed check/)
    expect(() => assertQualityCheck(order, 1000, input({ result: "passed", outcome: undefined }))).not.toThrow()
  })

  it("a partial credit must be above 0 and below the order", () => {
    expect(() => assertQualityCheck(order, 1000, input({ outcome: "partial_credit" }))).toThrow(/above 0/)
    expect(() => assertQualityCheck(order, 1000, input({ outcome: "partial_credit", credit_amount: 1000 }))).toThrow(/whole order/)
    expect(() => assertQualityCheck(order, 1000, input({ outcome: "partial_credit", credit_amount: 200 }))).not.toThrow()
    expect(() => assertQualityCheck(order, 1000, input({ credit_amount: 200 }))).toThrow(/Only a partial credit/)
  })
})
