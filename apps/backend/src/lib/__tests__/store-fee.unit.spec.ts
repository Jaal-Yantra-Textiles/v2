import { correctedFeeRow, storeFeeFor } from "../seller-store-settlement"

const row = (o: any = {}) => ({
  fee_type: "retail_split",
  order_total: 1150, // ₹1,050 quilt incl. 5% GST + ₹100 shipping
  payment_gateway_bps: 200,
  payment_gateway_amount: 23,
  commission_bps: 1500,
  commission_amount: 172.5,
  fee_amount: 195.5,
  ...o,
})
const quilt = { id: "l1", unit_price: 1050, quantity: 1, is_tax_inclusive: true, tax_lines: [{ rate: 5 }], adjustments: [] }

describe("store fee deducted from a seller's share", () => {
  it("own line (not drop-ship): the fee as accrued, 2% + 15% of the whole order", () => {
    expect(storeFeeFor({ items: [quilt] }, [row()], new Map(), 1)).toBe(195.5)
  })

  it("drop-ship line: 2% on the order, 15% only on the seller's cut", () => {
    // goods ₹1,000 ex GST, maker ₹850 → seller's cut ₹150; commission base = 1150 − 1050 + 150 = 250
    expect(storeFeeFor({ items: [quilt] }, [row()], new Map([["l1", 850]]), 1)).toBe(23 + 37.5)
  })

  it("a legacy single-rate commission row is deducted as accrued; none = 0", () => {
    expect(storeFeeFor({ items: [quilt] }, [{ fee_type: "commission", fee_amount: 21 }], new Map([["l1", 850]]), 1)).toBe(21)
    expect(storeFeeFor({ items: [quilt] }, [], new Map(), 1)).toBe(0)
  })
})

describe("the fee ledger follows the payout (drop-ship: 15% on the seller's cut)", () => {
  const accrued = (o: any = {}) => row({ status: "accrued", ...o })

  it("a drop-ship order's row is rewritten to what the payout deducts", () => {
    expect(correctedFeeRow({ items: [quilt] }, accrued(), new Map([["l1", 850]]), 1)).toEqual({
      fee_amount: 60.5,
      commission_amount: 37.5,
      payment_gateway_amount: 23,
      commission_base: 250,
    })
  })

  it("an own-line order already matches: nothing to change", () => {
    expect(correctedFeeRow({ items: [quilt] }, accrued(), new Map(), 1)).toBeNull()
  })

  it("an already-corrected row is left alone (idempotent)", () => {
    expect(correctedFeeRow({ items: [quilt] }, accrued({ fee_amount: 60.5, commission_amount: 37.5 }), new Map([["l1", 850]]), 1)).toBeNull()
  })

  it("never touches invoiced, waived or legacy rows", () => {
    expect(correctedFeeRow({ items: [quilt] }, accrued({ status: "invoiced" }), new Map([["l1", 850]]), 1)).toBeNull()
    expect(correctedFeeRow({ items: [quilt] }, accrued({ status: "waived" }), new Map([["l1", 850]]), 1)).toBeNull()
    expect(correctedFeeRow({ items: [quilt] }, { status: "accrued", fee_type: "commission", fee_amount: 21 }, new Map([["l1", 850]]), 1)).toBeNull()
  })
})
