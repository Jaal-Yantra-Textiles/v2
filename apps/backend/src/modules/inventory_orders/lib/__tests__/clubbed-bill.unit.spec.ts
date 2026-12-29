import {
  FABRIC_ALREADY_PAID,
  FABRIC_AT_OTHER_MAKER,
  FABRIC_SOLD_BY_MAKER,
  clubbedPrice,
  fabricRefusal,
  pricePerPiece,
} from "../clubbed-bill"
import { balanceHeldForQualityCheck } from "../purchase-bill-job"
import { billFirstPayment, billRefundDue, billReleased, nextBillStatus, nextBillStep } from "../purchase-bill"

const paid = (amount: number, kind: "deposit" | "balance" | "full" = "deposit") => ({ kind, amount, status: "paid" as const })
const credit = (amount: number, extra: Record<string, unknown> = {}) => ({ kind: "credit" as const, amount, status: "active", ...extra })

describe("one price for the finished design", () => {
  it("asks for all of the fabric and the making's deposit now, and the rest of the making later", () => {
    const p = clubbedPrice({ making: 8000, fabric: [5775, 1200] })
    expect(p).toEqual({ making: 8000, fabric: 6975, total: 14975, due_now: 10975, balance: 4000, payment_mode: "deposit", deposit_pct: 50 })
    expect(pricePerPiece(p.total, 20)).toBe(748.75)
  })

  it("in full: everything now, no balance", () => {
    expect(clubbedPrice({ making: 8000, fabric: [5775], payment_mode: "full", deposit_pct: 30 })).toMatchObject({
      total: 13775, due_now: 13775, balance: 0, deposit_pct: null,
    })
  })

  it("rounds each part to the rupee once, and the two payments always add up to the total", () => {
    for (const making of [1, 3, 999, 1001, 8333.5]) {
      for (const pct of [1, 33, 50, 67, 99]) {
        const p = clubbedPrice({ making, fabric: [100.5, 0.4, 33.49], deposit_pct: pct })
        expect(p.due_now + p.balance).toBe(p.total)
        expect(p.total).toBe(Math.round(making) + 101 + 0 + 33)
        expect(Number.isInteger(p.due_now)).toBe(true)
        // Never less than the fabric: JYT does not front it.
        expect(p.due_now).toBeGreaterThan(p.fabric)
      }
    }
  })

  it("has no price per piece without pieces", () => {
    expect(pricePerPiece(100, 0)).toBeNull()
    expect(pricePerPiece(100, null)).toBeNull()
    expect(pricePerPiece(100, 3)).toBe(33.33)
  })

  it("says why fabric cannot go on this maker's bill", () => {
    const f = { state: "unpaid" as const, kind: "purchase" as const, maker: null, seller: { id: "weaver", name: "W" } }
    expect(fabricRefusal(f, "stitcher")).toBeNull()
    expect(fabricRefusal(f, "weaver")).toBe(FABRIC_SOLD_BY_MAKER)
    expect(fabricRefusal({ ...f, state: "on_account" }, "stitcher")).toBe(FABRIC_ALREADY_PAID)
    expect(fabricRefusal({ ...f, state: "part_paid" }, "stitcher")).toBe(FABRIC_ALREADY_PAID)
    expect(fabricRefusal({ ...f, maker: { id: "other", name: null } }, "stitcher")).toBe(FABRIC_AT_OTHER_MAKER)
    expect(fabricRefusal({ ...f, maker: { id: "stitcher", name: null } }, "stitcher")).toBeNull()
  })
})

describe("a clubbed bill's payments", () => {
  const bill = { total: 14975, payment_mode: "deposit" as const, deposit_pct: 50, first_payment_amount: 10975, status: "awaiting_payment" }

  it("asks the frozen first amount, then the balance", () => {
    expect(nextBillStep(bill, [])).toEqual({ kind: "deposit", amount: 10975 })
    expect(nextBillStep(bill, [paid(10975)])).toEqual({ kind: "balance", amount: 4000 })
    expect(nextBillStep(bill, [paid(10975), paid(4000, "balance")])).toBeNull()
  })

  it("money that landed on the fabric's old link counts, and only the rest of the first payment is asked", () => {
    expect(nextBillStep(bill, [paid(5775, "full")])).toEqual({ kind: "deposit", amount: 5200 })
    expect(nextBillStatus(bill, [paid(5775, "full")])).toBe("awaiting_payment")
    expect(nextBillStatus(bill, [paid(5775, "full"), paid(5200)])).toBe("deposit_paid")
  })

  it("sends nothing out until the whole first payment is in", () => {
    expect(billReleased(bill, [])).toBe(false)
    expect(billReleased(bill, [paid(10974)])).toBe(false)
    expect(billReleased(bill, [paid(10975)])).toBe(true)
    expect(billReleased({ ...bill, status: "cancelled" }, [paid(10975)])).toBe(false)
  })

  it("fabric that lapsed comes off the first payment, not off the maker's deposit", () => {
    const off = [credit(5775, { purchase_bill_material_id: "pbmat_1" })]
    expect(billFirstPayment(bill, off)).toBe(5200)
    expect(nextBillStep(bill, [], off)).toEqual({ kind: "deposit", amount: 5200 })
    expect(nextBillStep(bill, [paid(5200)], off)).toEqual({ kind: "balance", amount: 4000 })
  })

  it("a credit for the making (or lost pieces) does not lower what must be in first", () => {
    const off = [credit(1000)]
    expect(nextBillStep(bill, [], off)).toEqual({ kind: "deposit", amount: 10975 })
    expect(nextBillStep(bill, [paid(10975)], off)).toEqual({ kind: "balance", amount: 3000 })
    // A credit so large that less than the first payment is owed: only what is owed.
    expect(nextBillStep(bill, [], [credit(9000)])).toEqual({ kind: "deposit", amount: 5975 })
    expect(billReleased(bill, [paid(5975)], [credit(9000)])).toBe(true)
  })

  it("a maker who declines after payment: only the making comes back", () => {
    expect(billRefundDue(bill, [paid(10975)], [credit(8000)])).toBe(4000)
    expect(nextBillStep(bill, [paid(10975)], [credit(8000)])).toBeNull()
  })

  it("the balance waits while the paid job is still held for its fabric", () => {
    const jobs = [{ status: "awaiting_payment" }]
    expect(balanceHeldForQualityCheck(jobs, bill)).toBe(true)
    expect(balanceHeldForQualityCheck(jobs, { first_payment_amount: null })).toBe(false)
    expect(balanceHeldForQualityCheck(jobs)).toBe(false)
  })

  it("an ordinary bill is unchanged", () => {
    const plain = { total: 1001, payment_mode: "deposit" as const, deposit_pct: 50, status: "awaiting_payment" }
    expect(nextBillStep(plain, [])).toEqual({ kind: "deposit", amount: 501 })
    expect(billReleased(plain, [paid(1)])).toBe(true)
    expect(billReleased(plain, [])).toBe(false)
    expect(billFirstPayment(plain)).toBeNull()
  })
})
