import { codOrderOfShipment, codRemainder, isCollectedCod, isJytHeldBuyerPayment, sellerRemainder } from "../jyt-link-seller-payouts"

const NOW = new Date("2026-12-26T12:00:00Z")
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000)
const PAYMENT = {
  id: "lpay_1",
  txnid: "tx1",
  partner_id: "ptr_sila",
  reference: "payses_1",
  status: "captured",
  merchant: "jyt",
  amount: 5000,
  verified_amount: 5000,
  verified_at: daysAgo(8),
  currency_code: "inr",
}
const owed = (p: any, moved = 0, bps = 200) => sellerRemainder(p, { movedToBalance: moved, gatewayBps: bps, now: NOW })

describe("the rest of a buyer payment JYT collected, owed to the seller", () => {
  it("is what the buyer paid, less the maker's share already on the balance, less the 2% gateway fee", () => {
    expect(owed(PAYMENT, 1650)).toMatchObject({
      paid: 5000,
      refunded: 0,
      moved_to_balance: 1650,
      gateway_fee: 100,
      share: 3250,
      owed: 3250,
      status: "payable",
    })
  })

  it("waits 7 days after PayU confirmed it, in case of a refund", () => {
    const fresh = owed({ ...PAYMENT, verified_at: daysAgo(6) })
    expect(fresh).toMatchObject({ status: "hold", owed: 4900 })
    expect(fresh.releasable_at).toBe(new Date(daysAgo(6).getTime() + 7 * 86_400_000).toISOString())
    expect(owed({ ...PAYMENT, verified_at: daysAgo(7) }).status).toBe("payable")
    // Never confirmed with a date: never payable by itself.
    expect(owed({ ...PAYMENT, verified_at: null }).status).toBe("hold")
  })

  it("a refund to the buyer comes off; a refused refund does not", () => {
    expect(owed({ ...PAYMENT, refunds: [{ amount: 1000, accepted: true }, { amount: 700, accepted: false }] })).toMatchObject({
      refunded: 1000,
      share: 3900,
    })
  })

  it("never goes below zero, and then nothing is owed", () => {
    expect(owed({ ...PAYMENT, refunds: [{ amount: 5000, accepted: true }] })).toMatchObject({ share: 0, owed: 0, status: "nothing_owed" })
    expect(owed(PAYMENT, 9999)).toMatchObject({ share: 0, status: "nothing_owed" })
  })

  it("once paid on it is never owed again, and keeps the fee it was paid with", () => {
    const paid = { ...PAYMENT, seller_paid_amount: 3250, seller_fee_amount: 100, seller_paid_at: daysAgo(1), seller_payout_ref: "UTR1" }
    expect(owed(paid, 1650, 500)).toMatchObject({ status: "paid", owed: 0, paid_on: 3250, gateway_fee: 100, overpaid: 0, payout_ref: "UTR1" })
  })

  it("paid on, then refunded to the buyer: the seller owes it back", () => {
    const paid = {
      ...PAYMENT,
      seller_paid_amount: 3250,
      seller_fee_amount: 100,
      seller_paid_at: daysAgo(1),
      refunds: [{ amount: 1000, accepted: true }],
    }
    expect(owed(paid, 1650)).toMatchObject({ status: "paid", owed: 0, share: 2250, overpaid: 1000 })
  })

  it("uses the amount PayU confirmed, not the amount asked for", () => {
    expect(owed({ ...PAYMENT, amount: 5000, verified_amount: 4000 })).toMatchObject({ paid: 4000, gateway_fee: 80 })
  })

  it("only a buyer's payment in JYT's own account counts", () => {
    expect(isJytHeldBuyerPayment(PAYMENT)).toBe(true)
    expect(isJytHeldBuyerPayment({ ...PAYMENT, merchant: "partner" })).toBe(false)
    expect(isJytHeldBuyerPayment({ ...PAYMENT, status: "pending" })).toBe(false)
    expect(isJytHeldBuyerPayment({ ...PAYMENT, metadata: { purpose: "deposit_topup" } } as any)).toBe(false)
    expect(isJytHeldBuyerPayment({ ...PAYMENT, currency_code: "usd" })).toBe(false)
  })

  describe("a sale JYT brought to the store", () => {
    const at = (p: any, moved = 0) => sellerRemainder(p, { movedToBalance: moved, gatewayBps: 200, commissionBps: 1500, now: NOW })

    it("pays 15% commission on top of the 2% gateway fee", () => {
      expect(at({ ...PAYMENT, jyt_brought: true })).toMatchObject({ gateway_fee: 100, jyt_brought: true, commission: 750, share: 4150, owed: 4150 })
    })

    it("a sale the seller brought themselves pays only the gateway fee, whatever the rate", () => {
      expect(at(PAYMENT)).toMatchObject({ gateway_fee: 100, jyt_brought: false, commission: 0, share: 4900 })
    })

    it("commission is on what the buyer kept paying: a refund lowers it", () => {
      expect(at({ ...PAYMENT, jyt_brought: true, refunds: [{ amount: 1000, accepted: true }] })).toMatchObject({ commission: 600, share: 3300 })
    })

    it("once paid on, the commission is the one it was paid with", () => {
      const paid = { ...PAYMENT, jyt_brought: true, seller_paid_amount: 4150, seller_fee_amount: 100, seller_commission_amount: 750, seller_paid_at: daysAgo(1) }
      expect(sellerRemainder(paid, { movedToBalance: 0, gatewayBps: 200, commissionBps: 3000, now: NOW })).toMatchObject({ commission: 750, share: 4150, overpaid: 0 })
    })

    it("cash on delivery: commission, still no gateway fee", () => {
      const cod = { id: "lmo_1", status: "delivered", reference_id: "order_1", delivered_at: daysAgo(8), cod_amount: 2000, cod_jyt_brought: true }
      expect(codRemainder(cod, { commissionBps: 1500, now: NOW })).toMatchObject({ gateway_fee: 0, commission: 300, owed: 1700 })
    })
  })

  describe("cash on delivery", () => {
    const COD = { id: "lmo_1", status: "delivered", reference_id: "order_1", display_ref: "#12", delivered_at: daysAgo(8), cod_amount: 2400 }

    it("is owed in full, with no gateway fee, 7 days after delivery", () => {
      expect(codRemainder(COD, { now: NOW })).toMatchObject({
        kind: "cod",
        txnid: "lmo_1",
        reference: "#12",
        paid: 2400,
        gateway_fee: 0,
        moved_to_balance: 0,
        owed: 2400,
        status: "payable",
      })
      expect(codRemainder({ ...COD, delivered_at: daysAgo(2) }, { now: NOW }).status).toBe("hold")
    })

    it("only a DELIVERED parcel collected cash: a returned or shipped one did not", () => {
      expect(isCollectedCod(COD)).toBe(true)
      expect(isCollectedCod({ ...COD, status: "returned" })).toBe(false)
      expect(isCollectedCod({ ...COD, status: "shipped" })).toBe(false)
      expect(isCollectedCod({ ...COD, cod_amount: null })).toBe(false)
      expect(isCollectedCod({ ...COD, delivered_at: null })).toBe(false)
    })

    it("a parcel the seller sent: only booked AND delivered counts", () => {
      const parcel = { id: "lshp_1", awb: "A1", status: "booked", reference_id: "ful_1", delivered_at: daysAgo(8), cod_amount: 1500 }
      expect(codRemainder(codOrderOfShipment(parcel), { now: NOW })).toMatchObject({ kind: "cod", txnid: "lshp_1", reference: "AWB A1", owed: 1500, status: "payable" })
      for (const over of [{ status: "canceled" }, { delivered_at: null }, { cod_amount: null }]) {
        expect(isCollectedCod(codOrderOfShipment({ ...parcel, ...over }))).toBe(false)
      }
    })

    it("once paid on it is not owed again", () => {
      expect(
        codRemainder({ ...COD, cod_paid_on_amount: 2400, cod_paid_on_at: daysAgo(1), cod_payout_ref: "UTR9" }, { now: NOW })
      ).toMatchObject({ status: "paid", owed: 0, paid_on: 2400, payout_ref: "UTR9" })
    })
  })
})

jest.mock("../../modules/partner_billing/resolve-fee-rate", () => ({
  ...jest.requireActual("../../modules/partner_billing/resolve-fee-rate"),
  resolveRetailFeeRates: jest.fn(async () => ({ gateway_bps: 200, commission_bps: 1500 })),
}))

describe("JYT's own store (house) keeps every rupee", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { listSellerRemainders } = require("../jyt-link-seller-payouts")
  const brought = { ...PAYMENT, jyt_brought: true }
  const containerFor = (house: boolean | undefined) => {
    const svc = {
      listLinkPayments: jest.fn(async () => [brought]),
      listLinkMakerOrders: jest.fn(async () => []),
      listLinkShipments: jest.fn(async () => []),
      listLinkDepositEntries: jest.fn(async () => []),
      listLinkAccounts: jest.fn(async () => (house === undefined ? [] : [{ partner_id: "ptr_sila", house }])),
    }
    return { resolve: () => svc } as any
  }

  it("a house store: no gateway fee, no commission even on a sale JYT brought", async () => {
    const out = await listSellerRemainders(containerFor(true), "ptr_sila", { includeAll: true, now: NOW })
    expect(out.payments[0]).toMatchObject({ paid: 5000, gateway_fee: 0, commission: 0, owed: 5000 })
    expect(out).toMatchObject({ gateway_fee_bps: 0, commission_bps: 0, house: true })
  })

  it("any other store still pays 2% and the commission on a sale JYT brought", async () => {
    for (const house of [false, undefined]) {
      const out = await listSellerRemainders(containerFor(house), "ptr_sila", { includeAll: true, now: NOW })
      expect(out.payments[0]).toMatchObject({ paid: 5000, gateway_fee: 100, commission: 750, owed: 4150 })
      expect(out).toMatchObject({ gateway_fee_bps: 200, commission_bps: 1500, house: false })
    }
  })
})
