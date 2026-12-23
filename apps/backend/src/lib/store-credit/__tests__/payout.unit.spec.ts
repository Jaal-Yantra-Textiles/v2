import { computeRetailSplitFee } from "../../../modules/partner_billing/compute-fee"
import { supplierPayForLine } from "../../dropship-supplier-pay"
import { sellerEarningsOn, settleStoreSale, storeFeeFor } from "../../seller-store-settlement"
import { allocateCredit, feeBaseFor, foldCreditUse, partnerCreditCap, redemptionsForOrder, type GrantLike } from "../rules"

/**
 * The payout numbers for store credit (founder, 2026-12-23), end to end
 * through the real fee and settlement functions.
 *
 * One order in a partner's store: a ₹10,000 piece + 5% GST = ₹10,500.
 * Store fee: 2% payment gateway + 15% commission (the code defaults).
 * The buyer uses ₹1,000 of store credit, so pays ₹9,500.
 */

const NOW = new Date("2026-12-20T00:00:00.000Z")
const GATEWAY_BPS = 200
const COMMISSION_BPS = 1500

const PARTNER = "partner_a"
const networkGrant: GrantLike = {
  id: "scgrant_net",
  customer_id: "cus_1",
  customer_email: "buyer@example.test",
  currency_code: "inr",
  scope: "network",
  partner_id: null,
  funded_by: "jyt",
  account_id: "sc_acc_net",
}
const partnerGrant: GrantLike = {
  ...networkGrant,
  id: "scgrant_own",
  scope: "partner",
  partner_id: PARTNER,
  funded_by: "partner",
  account_id: "sc_acc_own",
}
const grants = new Map([
  [networkGrant.account_id, networkGrant],
  [partnerGrant.account_id, partnerGrant],
])

const item = {
  id: "item_1",
  product_id: "prod_1",
  title: "Handloom Sari",
  quantity: 1,
  unit_price: 10000,
  is_tax_inclusive: false,
  adjustments: [],
  tax_lines: [{ rate: 5 }],
  detail: { delivered_quantity: 1 },
}

/** The order as Medusa stores it: `total` is what the buyer paid after credit. */
const order = (creditAccount: string | null, collected: "jyt" | "seller") => ({
  id: "order_1",
  display_id: 501,
  currency_code: "inr",
  total: creditAccount ? 9500 : 10500,
  items: [item],
  credit_lines: creditAccount ? [{ reference: "store-credit", reference_id: creditAccount, amount: 1000 }] : [],
  fulfillments: [{ id: "ful_1", delivered_at: "2026-12-10T00:00:00.000Z", canceled_at: null }],
  payment_collections: [
    {
      payments: [
        {
          provider_id: "pp_payu_payu",
          data: collected === "seller" ? { txnid: "t", partner_merchant_key: "their-own-key" } : { txnid: "t" },
          refunds: [],
        },
      ],
    },
  ],
})

/** What the accrual subscriber does, then what the settlement does. */
const settle = (o: ReturnType<typeof order>, collected: "jyt" | "seller") => {
  // What the ledger debited for the order's cart: the only proof of a spend.
  const debits = o.credit_lines.map((l) => ({ account_id: l.reference_id, amount: l.amount }))
  const use = foldCreditUse(redemptionsForOrder(debits, grants, { storePartnerId: PARTNER, collectedBy: collected }))
  const feeBase = feeBaseFor(o.total, use)
  const split = computeRetailSplitFee(feeBase, GATEWAY_BPS, COMMISSION_BPS)
  const feeRow = {
    fee_type: "retail_split",
    status: "accrued",
    order_total: feeBase,
    payment_gateway_bps: GATEWAY_BPS,
    payment_gateway_amount: split.payment_gateway_amount,
    commission_bps: COMMISSION_BPS,
    fee_amount: split.total_amount,
  }
  const fee = storeFeeFor(o, [feeRow], new Map(), 1)
  const row = settleStoreSale(o, { fxRate: 1, makerPay: new Map(), fee, now: NOW, credit: use })
  return { use, feeBase, fee, row }
}

describe("store credit and what the partner is paid", () => {
  it("no credit (the baseline): fee ₹1,785 on ₹10,500, partner gets ₹8,215", () => {
    const { feeBase, fee, row } = settle(order(null, "jyt"), "jyt")
    expect(feeBase).toBe(10500)
    expect(fee).toBe(1785)
    expect(row.amount).toBe(8215)
    expect(row.status).toBe("payable")
  })

  it("NETWORK credit ₹1,000, JYT collected: fee still on ₹10,500, partner still gets ₹8,215", () => {
    const { use, feeBase, fee, row } = settle(order("sc_acc_net", "jyt"), "jyt")
    expect(use).toEqual({ jyt_funded: 1000, partner_funded: 0, jyt_owes_partner: 0 })
    expect(feeBase).toBe(10500) // not the ₹9,500 the buyer paid
    expect(fee).toBe(1785)
    expect(row.goods).toBe(10000)
    expect(row.network_credit).toBe(1000)
    expect(row.partner_credit).toBe(0)
    expect(row.credit_owed).toBe(0)
    expect(row.amount).toBe(8215) // the same as with no credit: JYT bore the ₹1,000
    expect(row.status).toBe("payable")
  })

  it("NETWORK credit ₹1,000, the PARTNER collected ₹9,500 themselves: JYT owes the partner ₹1,000", () => {
    const { use, feeBase, fee, row } = settle(order("sc_acc_net", "seller"), "seller")
    expect(use).toEqual({ jyt_funded: 1000, partner_funded: 0, jyt_owes_partner: 1000 })
    expect(feeBase).toBe(10500)
    expect(fee).toBe(1785)
    expect(row.collected_by).toBe("seller")
    expect(row.credit_owed).toBe(1000)
    expect(row.amount).toBe(1000)
    // No longer "seller_collected, nothing owed": it follows delivery like any payable sale.
    expect(row.status).toBe("payable")
  })

  it("the same partner-collected sale with NO credit owes nothing", () => {
    const { row } = settle(order(null, "seller"), "seller")
    expect(row.status).toBe("seller_collected")
    expect(row.credit_owed).toBe(0)
  })

  it("PARTNER credit ₹1,000 on their own store, JYT collected: fee ₹1,615 on ₹9,500, partner gets ₹7,385", () => {
    const { use, feeBase, fee, row } = settle(order("sc_acc_own", "jyt"), "jyt")
    expect(use).toEqual({ jyt_funded: 0, partner_funded: 1000, jyt_owes_partner: 0 })
    expect(feeBase).toBe(9500) // like their own coupon: no fee on money they gave away
    expect(fee).toBe(1615)
    expect(row.partner_credit).toBe(1000)
    expect(row.network_credit).toBe(0)
    expect(row.amount).toBe(7385) // 10,000 − 1,615 − 1,000
    expect(row.status).toBe("payable")
  })

  it("PARTNER credit on their own store, partner collected: nothing owed either way", () => {
    const { use, row } = settle(order("sc_acc_own", "seller"), "seller")
    expect(use.jyt_owes_partner).toBe(0)
    expect(row.status).toBe("seller_collected")
    expect(row.credit_owed).toBe(0)
  })

  it("a drop-ship maker's pay is worked out from the item, so no credit ever lowers it", () => {
    const rule = { mode: "percent", cut_percent: 20 } as any
    const pay = supplierPayForLine(item, rule, 1).amount
    expect(pay).toBe(8000)
    // The line is identical with or without a credit line on the order.
    expect(order("sc_acc_net", "jyt").items[0]).toBe(order(null, "jyt").items[0])
  })

  it("a FORGED ₹100,000 store-credit line on a partner-collected order, with no ledger debit: JYT owes nothing", () => {
    const o = order(null, "seller")
    ;(o as any).credit_lines = [{ reference: "store-credit", reference_id: networkGrant.account_id, amount: 100000 }]
    // The ledger holds no debit for this cart, so there is nothing to fold.
    const use = foldCreditUse(redemptionsForOrder([], grants, { storePartnerId: PARTNER, collectedBy: "seller" }))
    expect(use).toEqual({ jyt_funded: 0, partner_funded: 0, jyt_owes_partner: 0 })
    const row = settleStoreSale(o, { fxRate: 1, makerPay: new Map(), fee: 0, now: NOW, credit: use })
    expect(row.status).toBe("seller_collected")
    expect(row.credit_owed).toBe(0)
  })

  it("DROP-SHIP: item ₹10,000, maker gets ₹8,000, the store holds ₹5,000 of its own credit: only ₹1,500 can be used", () => {
    const dropship = { ...item, tax_lines: [] }
    const makerPay = new Map([[dropship.id, supplierPayForLine(dropship, { mode: "percent", cut_percent: 20 } as any, 1).amount]])
    expect(makerPay.get(dropship.id)).toBe(8000)

    // What the store earns: ₹10,000 less the maker's ₹8,000, less JYT's fee
    // (2% gateway on ₹10,000 = ₹200, 15% on the store's ₹2,000 cut = ₹300).
    const earnings = sellerEarningsOn(
      { id: "cart_1", currency_code: "inr", items: [dropship] },
      { orderTotal: 10000, gatewayBps: GATEWAY_BPS, commissionBps: COMMISSION_BPS, makerPay, fxRate: 1 }
    )
    expect(earnings).toBe(1500)
    const cap = partnerCreditCap(earnings)

    const plan = allocateCredit([{ grant: partnerGrant, remaining: 5000 }], 10000, null, { partnerFundedCap: cap })
    expect(plan).toMatchObject({ ok: true, applied: 1500 })

    // And after the order: with ₹1,500 of its own credit the store's share is
    // not negative, so JYT pays none of the store's gift.
    const feeBase = 10000 - 1500
    const split = computeRetailSplitFee(feeBase, GATEWAY_BPS, COMMISSION_BPS)
    const feeRow = {
      fee_type: "retail_split",
      order_total: feeBase,
      payment_gateway_bps: GATEWAY_BPS,
      payment_gateway_amount: split.payment_gateway_amount,
      commission_bps: COMMISSION_BPS,
      fee_amount: split.total_amount,
    }
    const o = { ...order(null, "jyt"), items: [dropship], total: feeBase }
    const fee = storeFeeFor(o, [feeRow], makerPay, 1)
    const row = settleStoreSale(o, {
      fxRate: 1,
      makerPay,
      fee,
      now: NOW,
      credit: { jyt_funded: 0, partner_funded: 1500, jyt_owes_partner: 0 },
    })
    expect(row.goods - row.maker_pay - row.fee - row.partner_credit).toBeGreaterThanOrEqual(0)
    // Uncapped, the same ₹5,000 would have left the store ₹3,000+ short, absorbed by JYT.
    const uncapped = settleStoreSale(o, {
      fxRate: 1,
      makerPay,
      fee,
      now: NOW,
      credit: { jyt_funded: 0, partner_funded: 5000, jyt_owes_partner: 0 },
    })
    expect(uncapped.goods - uncapped.maker_pay - uncapped.fee - uncapped.partner_credit).toBeLessThan(-3000)
    expect(uncapped.amount).toBe(0)
  })
})
