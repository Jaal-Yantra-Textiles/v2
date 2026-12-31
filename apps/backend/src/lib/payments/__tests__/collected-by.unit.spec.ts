import { collectedSplit, jytPaysMaker } from "../collected-by"
import { settleStoreSale } from "../../seller-store-settlement"

const DONE = "2026-12-10T00:00:00.000Z"
const order = (payments: any[], over: any = {}) => ({ id: "o", currency_code: "inr", payment_collections: payments.map((p) => ({ payments: [p] })), ...over })
const jyt = (amount: number, over: any = {}) => ({ provider_id: "pp_payu_payu", data: { txnid: "t", collected_by: "jyt" }, amount, captured_at: DONE, ...over })
const own = (amount: number, over: any = {}) => ({ provider_id: "pp_payu_payu", data: { partner_merchant_key: "k", collected_by: "seller" }, amount, captured_at: DONE, ...over })
const cash = (amount: number, over: any = {}) => ({ provider_id: "pp_system_default", data: {}, amount, ...over })

describe("who holds the buyer's money, payment by payment", () => {
  it("adds up each side, whichever was paid first", () => {
    expect(collectedSplit(order([jyt(2000), own(1000)]))).toEqual({ by: "both", jyt: 2000, seller: 1000 })
    expect(collectedSplit(order([own(1000), jyt(2000)]))).toEqual({ by: "both", jyt: 2000, seller: 1000 })
    expect(collectedSplit(order([jyt(2000), jyt(500)]))).toEqual({ by: "jyt", jyt: 2500, seller: 0 })
    expect(collectedSplit(order([own(2000), own(500)]))).toEqual({ by: "seller", jyt: 0, seller: 2500 })
    expect(collectedSplit({})).toEqual({ by: "jyt", jyt: 0, seller: 0 })
  })

  it("a dedicated server's PayU payment says whose account JYT used", () => {
    const link = (collected_by?: string) => order([{ provider_id: "pp_jyt-link-payu_jyt-link-payu", data: { via: "jyt-link", collected_by }, amount: 10, captured_at: DONE }])
    expect(collectedSplit(link("seller")).by).toBe("seller")
    expect(collectedSplit(link("jyt")).by).toBe("jyt")
    expect(collectedSplit(link()).by).toBe("jyt")
  })

  it("money given back is held by nobody", () => {
    expect(collectedSplit(order([jyt(1000, { refunds: [{ amount: 1000 }] }), own(1000)]))).toMatchObject({ by: "seller", jyt: 0, seller: 1000 })
    expect(collectedSplit(order([jyt(1000, { refunds: [{ amount: 400 }] }), own(1000)]))).toEqual({ by: "both", jyt: 600, seller: 1000 })
    expect(collectedSplit(order([own(1000, { canceled_at: DONE }), jyt(1000)])).by).toBe("jyt")
  })

  it("cash on delivery that was then paid by link is not counted twice; cash still to come is", () => {
    expect(collectedSplit(order([cash(2000), own(2000)]))).toEqual({ by: "seller", jyt: 0, seller: 2000 })
    expect(collectedSplit(order([cash(2000), own(500)]))).toEqual({ by: "both", jyt: 2000, seller: 500 })
  })

  it("cash at the seller's counter is theirs; a link paid to JYT on the same order is not", () => {
    const o = order([cash(2000, { captured_at: DONE }), jyt(1000)])
    expect(collectedSplit(o, { cashAtSellerPickup: true })).toEqual({ by: "both", jyt: 1000, seller: 2000 })
    expect(collectedSplit(o).by).toBe("jyt")
    const byLink = { payment_collections: [{ metadata: { external_payment: { txnid: "t" } }, payments: [cash(1000)] }] }
    expect(collectedSplit(byLink, { cashAtSellerPickup: true }).by).toBe("jyt")
  })
})

describe("a sale paid partly to JYT and partly to the seller", () => {
  const sale = (payments: any[], goods = 3000) =>
    order(payments, {
      items: [{ id: "i", quantity: 1, unit_price: goods, detail: { delivered_quantity: 1 } }],
      fulfillments: [{ delivered_at: "2026-12-10T00:00:00.000Z" }],
    })
  const worth = (o: any, ctx: any = {}) => settleStoreSale(o, { fxRate: 1, makerPay: new Map(), now: new Date("2026-12-28"), ...ctx })

  it("the seller's part comes off their share", () => {
    expect(worth(sale([jyt(2000), own(1000)]), { fee: 510 })).toMatchObject({ status: "payable", collected_by: "jyt", seller_has: 1000, amount: 1490 })
    expect(worth(sale([own(1000), jyt(2000)]), { fee: 510 }).amount).toBe(1490)
    // Paid wholly to one side: as before.
    expect(worth(sale([jyt(3000)]), { fee: 510 })).toMatchObject({ seller_has: 0, amount: 2490 })
    expect(worth(sale([own(3000)]), { fee: 510 }).status).toBe("seller_collected")
  })

  it("JYT never pays out more than it holds, nor below zero", () => {
    expect(worth(sale([jyt(200), own(2800)]), { fee: 510 }).amount).toBe(0)
    expect(worth(sale([jyt(500), own(1000)])).amount).toBe(500)
  })

  it("refunds from either side are counted once", () => {
    expect(worth(sale([jyt(2000), own(1000, { refunds: [{ amount: 300 }] })])).amount).toBe(2000)
    expect(worth(sale([jyt(2000, { refunds: [{ amount: 300 }] }), own(1000)])).amount).toBe(1700)
  })

  it("the maker is paid by JYT when its part covers them, else by the seller", () => {
    const makerPay = new Map([["i", 2400]])
    expect(worth(sale([jyt(2600), own(400)]), { makerPay })).toMatchObject({ maker_pay: 2400, amount: 200 })
    expect(worth(sale([jyt(1000), own(2000)]), { makerPay })).toMatchObject({ maker_pay: 0, amount: 1000 })
    const split = { by: "both" as const, jyt: 0, seller: 0 }
    expect([jytPaysMaker(split, 2400, 2400), jytPaysMaker(split, 2399, 2400)]).toEqual([true, false])
    expect(jytPaysMaker({ ...split, by: "seller" }, 9999, 1)).toBe(false)
  })

  it("a sale in another currency is added up in rupees", () => {
    expect(worth({ ...sale([jyt(100), own(50)], 150), currency_code: "aud" }, { fxRate: 55 })).toMatchObject({ seller_has: 2750, amount: 5500 })
  })
})
