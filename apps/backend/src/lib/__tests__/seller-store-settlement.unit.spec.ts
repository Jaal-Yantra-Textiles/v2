import {
  foldStoreSaleClaims,
  fullyDeliveredAt,
  refundedAmount,
  sellerChannels,
  settleStoreSale,
  shippingShortfall,
} from "../seller-store-settlement"

import { collectedSplit } from "../payments/collected-by"

const NOW = new Date("2026-12-20T00:00:00.000Z")

const item = (over: any = {}) => ({
  id: "item_1",
  product_id: "prod_1",
  title: "Kantha Quilt",
  variant_title: "Queen",
  quantity: 1,
  unit_price: 12500,
  is_tax_inclusive: false,
  adjustments: [],
  tax_lines: [{ rate: 5 }],
  detail: { delivered_quantity: 1 },
  ...over,
})

const order = (over: any = {}) => ({
  id: "order_1",
  display_id: 350,
  currency_code: "inr",
  items: [item()],
  fulfillments: [{ id: "ful_1", delivered_at: "2026-12-10T00:00:00.000Z", canceled_at: null }],
  payment_collections: [{ payments: [{ provider_id: "pp_payu_payu", data: { txnid: "t" }, refunds: [] }] }],
  ...over,
})

const settle = (o: any, makerPay = new Map<string, number>(), now = NOW) =>
  settleStoreSale(o, { fxRate: 1, makerPay, now, collectedBy: undefined })

describe("settleStoreSale", () => {
  it("delivered more than 7 days ago: the seller gets the price before tax", () => {
    const r = settle(order())
    expect(r.status).toBe("payable")
    expect(r.goods).toBe(12500)
    expect(r.amount).toBe(12500)
    expect(r.releasable_at).toBe("2026-12-17T00:00:00.000Z")
  })

  it("a tax-inclusive price is paid without the tax", () => {
    const r = settle(order({ items: [item({ unit_price: 13125, is_tax_inclusive: true })] }))
    expect(r.amount).toBe(12500)
  })

  it("discounts come off, the maker's pay comes off a drop-ship line", () => {
    const r = settle(order({ items: [item({ adjustments: [{ amount: 500 }] })] }), new Map([["item_1", 10000]]))
    expect(r.goods).toBe(12000)
    expect(r.maker_pay).toBe(10000)
    expect(r.amount).toBe(2000)
  })

  it("refunds to the buyer come off; never below zero", () => {
    const refunded = order({
      payment_collections: [{ payments: [{ data: {}, refunds: [{ amount: 3000 }] }] }],
    })
    expect(settle(refunded).amount).toBe(9500)
    const full = order({ payment_collections: [{ payments: [{ data: {}, refunds: [{ amount: 13125 }] }] }] })
    expect(settle(full).amount).toBe(0)
  })

  it("inside the 7-day window: not yet payable", () => {
    expect(settle(order(), undefined, new Date("2026-12-16T23:59:00.000Z")).status).toBe("return_window")
  })

  it("not every item delivered: awaiting delivery", () => {
    const r = settle(order({ items: [item(), item({ id: "item_2", detail: { delivered_quantity: 0 } })] }))
    expect(r.status).toBe("awaiting_delivery")
    expect(r.releasable_at).toBeNull()
  })

  it("nobody can say who has the cash: kept in sight with its amount, never written off", () => {
    const r = settleStoreSale(order(), { fxRate: 1, makerPay: new Map(), now: NOW, collectedBy: "unsure" })
    expect(r).toMatchObject({ status: "check_payment", collected_by: "unsure", amount: 12500 })
  })

  it("paid into the seller's own account: seller_collected", () => {
    const own = order({ payment_collections: [{ payments: [{ data: { partner_merchant_key: "k" } }] }] })
    expect(settle(own).status).toBe("seller_collected")
  })

  it("a deposit JYT took before the order counts as JYT's part, not as nothing", () => {
    const paid = (data: any, amount: number) => [{ payments: [{ data, amount, captured_at: "2026-12-01", refunds: [] }] }]
    const deposit = { held_deposit: { jyt: 2000, seller: 0 } }
    // The rest (13125 - 2000) went into the seller's own account.
    const own = settle(order({ payment_collections: paid({ partner_merchant_key: "k" }, 11125), ...deposit }))
    expect(own).toMatchObject({ status: "payable", collected_by: "jyt", seller_has: 11125, amount: 1375 })
    // All of it is with JYT: the same as a sale without a deposit.
    expect(settle(order({ payment_collections: paid({}, 11125), ...deposit }))).toMatchObject({ seller_has: 0, amount: 12500 })
    // The other way round, the deposit is the seller's part.
    const theirs = settle(order({ payment_collections: paid({}, 11125), held_deposit: { jyt: 0, seller: 2000 } }))
    expect(theirs).toMatchObject({ seller_has: 2000, amount: 10500 })
    // Cash still to be collected is not hidden by a deposit that is larger.
    const cod = [{ payments: [{ provider_id: "pp_system_default", data: {}, amount: 1000 }] }]
    expect(collectedSplit(order({ payment_collections: cod, held_deposit: { jyt: 2000, seller: 0 } }))).toEqual({ by: "jyt", jyt: 3000, seller: 0 })
  })

  it("a non-INR sale is converted at the given rate", () => {
    const r = settleStoreSale(order({ currency_code: "aud", items: [item({ unit_price: 200 })] }), {
      fxRate: 55,
      makerPay: new Map(),
      now: NOW,
    })
    expect(r.amount).toBe(11000)
    expect(r.order_currency).toBe("aud")
  })
})

describe("fullyDeliveredAt / refundedAmount", () => {
  it("takes the latest delivery and ignores canceled fulfilments", () => {
    expect(
      fullyDeliveredAt(
        order({
          fulfillments: [
            { delivered_at: "2026-12-08T00:00:00.000Z" },
            { delivered_at: "2026-12-11T00:00:00.000Z" },
            { delivered_at: null, canceled_at: "2026-12-01T00:00:00.000Z" },
          ],
        })
      )
    ).toBe("2026-12-11T00:00:00.000Z")
  })

  it("no fulfilment, nothing delivered", () => {
    expect(fullyDeliveredAt(order({ fulfillments: [] }))).toBeNull()
  })

  it("without item detail, every live fulfilment must be delivered", () => {
    const noDetail = [item({ detail: undefined })]
    expect(
      fullyDeliveredAt(order({ items: noDetail, fulfillments: [{ delivered_at: null }, { delivered_at: "2026-12-10" }] }))
    ).toBeNull()
  })

  it("sums refunds on live payments only", () => {
    expect(
      refundedAmount({
        payment_collections: [
          { payments: [{ refunds: [{ amount: 100 }, { amount: 50 }] }, { canceled_at: "x", refunds: [{ amount: 999 }] }] },
        ],
      })
    ).toBe(150)
  })
})

describe("sellerChannels", () => {
  const stores = [
    { id: "store_house", name: "JYT", default_sales_channel_id: "sc_house" },
    { id: "store_a", name: "Silau", default_sales_channel_id: "sc_a" },
    { id: "store_b", name: "Other", default_sales_channel_id: "sc_b" },
    { id: "store_shared", name: "Leaky", default_sales_channel_id: "sc_house" },
  ]
  const links = [
    { partner_id: "p_a", store_id: "store_a" },
    { partner_id: "p_b", store_id: "store_b" },
    { partner_id: "p_a", store_id: "store_shared" },
  ]

  it("a partner owns its own store's channel", () => {
    expect(Array.from(sellerChannels("p_a", stores, links).entries())).toEqual([["sc_a", "Silau"]])
  })

  it("never JYT's own channel, even when a partner store points at it", () => {
    expect(sellerChannels("p_a", stores, links).has("sc_house")).toBe(false)
  })

  it("never another partner's channel, and nothing for a partner without a store", () => {
    expect(sellerChannels("p_a", stores, links).has("sc_b")).toBe(false)
    expect(sellerChannels("p_none", stores, links).size).toBe(0)
  })

  it("a store linked to two partners belongs to neither", () => {
    const both = [...links, { partner_id: "p_b", store_id: "store_a" }]
    expect(sellerChannels("p_a", stores, both).has("sc_a")).toBe(false)
  })
})

describe("foldStoreSaleClaims (#2815)", () => {
  const line = (over: Record<string, any>) => ({
    order_id: "order_5002",
    amount: 100,
    created_at: "2026-12-08T00:00:00.000Z",
    submission: { status: "Draft" },
    ...over,
  })

  it("sums live store-sale lines per order and skips rejected payouts", () => {
    const { claims, paidElsewhere } = foldStoreSaleClaims([
      line({ source_type: "store_sale", amount: 500 }),
      line({ source_type: "store_sale", amount: 250 }),
      line({ source_type: "store_sale", amount: 999, submission: { status: "Rejected" } }),
    ])
    expect(claims.get("order_5002")).toBe(750)
    expect(paidElsewhere.size).toBe(0)
  })

  it("an older run payout on the order settled the sale (Devdaru #5002, ₹8,974 in Aug 2026)", () => {
    const { claims, paidElsewhere } = foldStoreSaleClaims([
      line({ source_type: "run", amount: 8974, created_at: "2026-08-28T00:00:00.000Z", submission: { status: "Paid" } }),
    ])
    expect(paidElsewhere.has("order_5002")).toBe(true)
    expect(claims.has("order_5002")).toBe(false)
  })

  it("a run line from after store-sale lines existed does not hide the sale", () => {
    const { paidElsewhere } = foldStoreSaleClaims([
      line({ source_type: "run", amount: 1100, created_at: "2026-12-07T10:00:00.000Z" }),
    ])
    expect(paidElsewhere.size).toBe(0)
  })

  it("a rejected older payout settles nothing", () => {
    const { paidElsewhere } = foldStoreSaleClaims([
      line({ source_type: "run", created_at: "2026-08-28T00:00:00.000Z", submission: { status: "Rejected" } }),
    ])
    expect(paidElsewhere.size).toBe(0)
  })
})

describe("shipping shortfall (courier cost beyond the buyer's shipping, from 1 Jan 2027)", () => {
  const fee = (charges: any[]) => ({ id: "pfee_1", currency_code: "inr", metadata: { shipping_charges: charges } })
  const ch = (amount: number, recorded_at = "2027-01-05T00:00:00Z", currency_code = "INR") => ({
    fulfillment_id: `ful_${amount}`, amount, currency_code, carrier: "dtdc", awb: null, recorded_at,
  })
  const o = (shipping: number[]) => ({ id: "order_1", currency_code: "inr", shipping_methods: shipping.map((amount) => ({ amount })) })

  it("deducts what the courier cost beyond what the buyer paid", () => {
    expect(shippingShortfall(o([80]), [fee([ch(130)])])).toBe(50)
    expect(shippingShortfall(o([80]), [fee([ch(60), ch(70)])])).toBe(50)
  })
  it("deducts nothing when the buyer's charge covers the courier", () => {
    expect(shippingShortfall(o([150]), [fee([ch(130)])])).toBe(0)
  })
  it("ignores parcels before the notice date, foreign-currency lines, and orders with no JYT label", () => {
    expect(shippingShortfall(o([0]), [fee([ch(130, "2026-12-31T23:59:00Z")])])).toBe(0)
    expect(shippingShortfall(o([0]), [fee([ch(5, undefined, "EUR")])])).toBe(0)
    expect(shippingShortfall(o([0]), [])).toBe(0)
  })
  it("comes off the seller's amount", () => {
    const base = order()
    const without = settleStoreSale(base, { fxRate: 1, makerPay: new Map(), now: NOW, collectedBy: "jyt" })
    const withShip = settleStoreSale(base, { fxRate: 1, makerPay: new Map(), now: NOW, collectedBy: "jyt", shipping: 50 })
    expect(withShip.shipping).toBe(50)
    expect(withShip.amount).toBe(without.amount - 50)
  })
})
