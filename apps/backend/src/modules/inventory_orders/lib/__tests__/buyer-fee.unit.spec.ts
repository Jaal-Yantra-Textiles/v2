import { buyerFee, buyerPayable, buyerShareOf, buyerUnitPrice, orderFeeBps, purchaseFeeBps } from "../buyer-fee"
import { orderPayableCeiling } from "../order-charges"

describe("JYT's margin on a producer's purchase", () => {
  it("the buyer pays the supplier's price plus 10%; the supplier's figure does not move", () => {
    const order = { total_price: 4800, jyt_fee_bps: 1000 }
    expect(buyerFee(order)).toBe(480)
    expect(buyerPayable(order, [])).toBe(5280)
    expect(orderPayableCeiling(order, [])).toBe(4800)
  })

  it("an order with no share on it has no fee: old orders read exactly as before", () => {
    for (const order of [{ total_price: 4800 }, { total_price: 4800, jyt_fee_bps: null }, { total_price: 4800, jyt_fee_bps: 0 }]) {
      expect(buyerFee(order)).toBe(0)
      expect(buyerPayable(order, [{ type: "shipping", amount: 120 }])).toBe(orderPayableCeiling(order, [{ type: "shipping", amount: 120 }]))
    }
  })

  it("the fee is on the goods only: courier and tax pass through, a discount does not shrink it", () => {
    const order = { total_price: 1000, jyt_fee_bps: 1000 }
    expect(buyerPayable(order, [{ type: "shipping", amount: 150 }, { type: "tax", amount: 50 }])).toBe(1300)
    expect(buyerPayable(order, [{ type: "discount", amount: 200 }])).toBe(900)
  })

  it("rounds once on the order, half up to the paisa", () => {
    expect(buyerFee({ total_price: 333.33, jyt_fee_bps: 1000 })).toBe(33.33)
    expect(buyerFee({ total_price: 0.05, jyt_fee_bps: 1000 })).toBe(0.01)
    expect(buyerFee({ total_price: 1234.55, jyt_fee_bps: 1000 })).toBe(123.46)
    // Three lines of 33.335 each: per-line rounding would give 10.02; the order gives 10.
    expect(buyerFee({ total_price: 100.01, jyt_fee_bps: 1000 })).toBe(10)
  })

  it("goods that shrink after a shortfall take the fee down with them", () => {
    expect(buyerPayable({ total_price: 2400, jyt_fee_bps: 1000 }, [])).toBe(2640)
  })

  it("a share that is not a sane whole number charges nothing, never a guess", () => {
    for (const bad of [-100, 10.5, 5001, "abc", NaN, Infinity]) {
      expect(orderFeeBps({ total_price: 100, jyt_fee_bps: bad as any })).toBe(0)
    }
    expect(buyerFee({ total_price: -500, jyt_fee_bps: 1000 })).toBe(0)
  })

  it("a part of the goods comes back with its share of the fee", () => {
    const order = { total_price: 4800, jyt_fee_bps: 1000 }
    expect(buyerShareOf(order, 1200)).toBe(1320)
    expect(buyerShareOf({ total_price: 4800 }, 1200)).toBe(1200)
    expect(buyerUnitPrice(order, 1000)).toBe(1100)
  })

  it("the setting for new purchases: 10% unless a sane whole number is set", () => {
    expect(purchaseFeeBps({})).toBe(1000)
    expect(purchaseFeeBps({ JYT_PURCHASE_FEE_BPS: "750" })).toBe(750)
    expect(purchaseFeeBps({ JYT_PURCHASE_FEE_BPS: "0" })).toBe(0)
    for (const bad of ["", "ten", "-5", "9000", "12.5"]) expect(purchaseFeeBps({ JYT_PURCHASE_FEE_BPS: bad })).toBe(1000)
  })
})
