import {
  commissionOf,
  computePartnerBill,
  previousMonth,
  type BillFeeRow,
  type BillOffer,
  type BillPlanRenewal,
  type BillShipment,
} from "../partner-bill"

const period = previousMonth(new Date("2027-01-01T03:00:00Z")) // Dec 2026
const NOW = new Date("2027-01-01T03:00:00Z")

const monthly = (over: Partial<BillPlanRenewal> = {}): BillPlanRenewal => ({
  payment_id: "subpay_1",
  subscription_id: "sub_1",
  plan_name: "Your own payment account",
  months: 1,
  amount: 1000,
  currency_code: "inr",
  period_start: "2026-12-15T00:00:00Z",
  ...over,
})

const fee = (over: Partial<BillFeeRow> = {}): BillFeeRow => ({
  id: "fee_1",
  order_id: "order_1",
  display_id: 501,
  currency_code: "inr",
  fee_amount: 1700,
  commission_amount: 1500,
  payment_gateway_amount: 200,
  status: "accrued",
  accrued_at: "2026-12-10T00:00:00Z",
  collected_by: "seller",
  ...over,
})

const offer = (over: Partial<BillOffer>): BillOffer => ({
  id: "ptboff_1",
  kind: "free_plan_months",
  value: 2,
  remaining: 2,
  status: "active",
  expires_at: null,
  reason: "10 production runs",
  ...over,
})

const bill = (over: Partial<Parameters<typeof computePartnerBill>[0]> = {}) =>
  computePartnerBill({
    period,
    renewals: [],
    fees: [],
    offers: [],
    owed_now: 0,
    open_credits: 0,
    rates: { eur: 90 },
    now: NOW,
    ...over,
  })

describe("partner monthly bill (#2732)", () => {
  it("bills December on 1 January", () => {
    expect(period.start.toISOString()).toBe("2026-12-01T00:00:00.000Z")
    expect(period.end.toISOString()).toBe("2027-01-01T00:00:00.000Z")
  })

  it("₹1,000 plan + 15% on an own-account sale; the 2% is not billed", () => {
    const b = bill({ renewals: [monthly()], fees: [fee()] })
    expect(b.plan_amount).toBe(1000)
    expect(b.fees_amount).toBe(1500)
    expect(b.total).toBe(2500)
    expect(b.amount_due).toBe(2500)
    expect(b.fee_ids).toEqual(["fee_1"])
    expect(b.plan_payment_ids).toEqual(["subpay_1"])
  })

  it("a sale JYT collected is never billed (its fee came off the payout)", () => {
    const b = bill({ fees: [fee({ collected_by: "jyt" })] })
    expect(b.fees_amount).toBe(0)
    expect(b.empty).toBe(true)
    expect(b.skipped[0].reason).toMatch(/JYT collected/)
  })

  it("skips fees from other months and fees already billed or reversed", () => {
    const b = bill({
      fees: [
        fee({ id: "nov", accrued_at: "2026-11-30T23:59:00Z" }),
        fee({ id: "inv", status: "invoiced" }),
        fee({ id: "rev", status: "reversed" }),
      ],
    })
    expect(b.fees_amount).toBe(0)
    expect(b.skipped.map((s) => s.id)).toEqual(["nov", "inv", "rev"])
  })

  it("a yearly plan bills ₹10,000 in its renewal month only", () => {
    const y = monthly({ months: 12, amount: 10000, plan_name: "Your own payment account (yearly)" })
    expect(bill({ renewals: [y] }).plan_amount).toBe(10000)
    expect(bill({ renewals: [{ ...y, period_start: "2026-11-15T00:00:00Z" }] }).plan_amount).toBe(0)
  })

  it("converts foreign-currency fees to INR, and skips a currency with no rate", () => {
    const b = bill({
      fees: [
        fee({ id: "eur", currency_code: "eur", commission_amount: 10 }),
        fee({ id: "chf", currency_code: "chf", commission_amount: 10 }),
      ],
    })
    expect(b.fees_amount).toBe(900)
    expect(b.skipped).toEqual([{ id: "chf", reason: "no rate for chf" }])
  })

  describe("offers", () => {
    it("2 free months waive a monthly renewal and leave 1 month for next time", () => {
      const b = bill({ renewals: [monthly()], fees: [fee()], offers: [offer({})] })
      expect(b.discount_amount).toBe(1000)
      expect(b.total).toBe(1500)
      expect(b.offer_uses).toEqual([{ offer_id: "ptboff_1", remaining_after: 1, used_up: false }])
    })

    it("on a yearly renewal, 2 free months take 2/12 off ₹10,000", () => {
      const y = monthly({ months: 12, amount: 10000 })
      const b = bill({ renewals: [y], offers: [offer({})] })
      expect(b.discount_amount).toBe(1666.67)
      expect(b.offer_uses[0]).toEqual({ offer_id: "ptboff_1", remaining_after: 0, used_up: true })
    })

    it("% off applies to the fees only, and counts down its bills", () => {
      const b = bill({
        renewals: [monthly()],
        fees: [fee()],
        offers: [offer({ kind: "fees_percent_off", value: 50, remaining: 3 })],
      })
      expect(b.discount_amount).toBe(750)
      expect(b.total).toBe(1750)
      expect(b.offer_uses[0]).toEqual({ offer_id: "ptboff_1", remaining_after: 2, used_up: false })
    })

    it("a fixed amount off never takes the bill below zero and is used once", () => {
      const b = bill({ fees: [fee()], offers: [offer({ kind: "fixed_off", value: 5000, remaining: null })] })
      expect(b.total).toBe(0)
      expect(b.discount_amount).toBe(1500)
      expect(b.offer_uses[0].used_up).toBe(true)
    })

    it("ignores expired, cancelled and used-up offers", () => {
      const b = bill({
        renewals: [monthly()],
        offers: [
          offer({ id: "exp", expires_at: "2026-12-31T00:00:00Z" }),
          offer({ id: "can", status: "cancelled" }),
          offer({ id: "zero", remaining: 0 }),
        ],
      })
      expect(b.discount_amount).toBe(0)
      expect(b.offer_uses).toEqual([])
    })
  })

  describe("taking from what JYT owes first", () => {
    it("deducts what JYT owes and links the rest", () => {
      const b = bill({ renewals: [monthly()], fees: [fee()], owed_now: 1800 })
      expect(b.deducted_amount).toBe(1800)
      expect(b.amount_due).toBe(700)
    })

    it("never deducts more than the bill", () => {
      const b = bill({ renewals: [monthly()], owed_now: 50000 })
      expect(b.deducted_amount).toBe(1000)
      expect(b.amount_due).toBe(0)
    })

    it("does not count money already held back by open credits", () => {
      const b = bill({ renewals: [monthly()], fees: [fee()], owed_now: 1800, open_credits: 1500 })
      expect(b.deducted_amount).toBe(300)
      expect(b.amount_due).toBe(2200)
    })
  })

  it("commissionOf falls back to fee minus gateway when the split is missing", () => {
    expect(commissionOf(fee({ commission_amount: null }))).toBe(1500)
  })
})

describe("computePartnerBill — shipping (5 included a month, up to 1 kg)", () => {
  const JAN = previousMonth(new Date("2027-02-01T03:00:00Z"))
  const FEB1 = new Date("2027-02-01T03:00:00Z")
  const parcel = (i: number, over: Partial<BillShipment> = {}): BillShipment => ({
    fulfillment_id: `ful_${i}`,
    order_id: `order_${i}`,
    display_id: 600 + i,
    amount: 100,
    currency_code: "inr",
    carrier: "dtdc",
    awb: `AWB${i}`,
    recorded_at: `2027-01-${String(10 + i).padStart(2, "0")}T00:00:00Z`,
    weight_kg: 0.5,
    collected_by: "seller",
    ...over,
  })
  const jan = (shipments: BillShipment[]) => bill({ period: JAN, now: FEB1, shipments })

  it("includes the first five parcels and bills the sixth at courier cost", () => {
    const b = jan([1, 2, 3, 4, 5, 6].map((i) => parcel(i)))
    const ship = b.lines.filter((l) => l.type === "shipping") as any[]
    expect(ship.filter((l) => l.included)).toHaveLength(5)
    expect(ship.find((l) => l.fulfillment_id === "ful_6")).toMatchObject({ included: false, amount: 100 })
    expect(b.shipping_amount).toBe(100)
    expect(b.total).toBe(100)
    expect(b.empty).toBe(false)
    expect(b.shipment_fulfillment_ids).toHaveLength(6)
  })

  it("parcels a maker order already took count against the same five (#3062)", () => {
    const b = bill({ period: JAN, now: FEB1, shipments: [1, 2, 3].map((i) => parcel(i)), included_already: 4 })
    const ship = b.lines.filter((l) => l.type === "shipping") as any[]
    expect(ship.map((l) => l.included)).toEqual([true, false, false])
    expect(ship[0].label).toMatch(/included \(5 of 5\)/)
    expect(b.shipping_amount).toBe(200)
    // All five already used elsewhere: every parcel here is billed.
    const none = bill({ period: JAN, now: FEB1, shipments: [parcel(1)], included_already: 7 })
    expect((none.lines.filter((l) => l.type === "shipping") as any[])[0]).toMatchObject({ included: false, amount: 100 })
  })

  it("a parcel over 1 kg is billed and leaves its included slot for a lighter one", () => {
    const b = jan([parcel(1, { weight_kg: 2.5, amount: 300 }), ...[2, 3, 4, 5, 6].map((i) => parcel(i))])
    expect(b.shipping_amount).toBe(300)
    const heavy = b.lines.find((l: any) => l.fulfillment_id === "ful_1") as any
    expect(heavy.label).toContain("over 1 kg")
  })

  it("exactly 1 kg and an unknown weight both count as included", () => {
    const b = jan([parcel(1, { weight_kg: 1 }), parcel(2, { weight_kg: null })])
    expect(b.shipping_amount).toBe(0)
  })

  it("never bills a parcel on a sale JYT collected", () => {
    const b = jan([1, 2, 3, 4, 5, 6, 7].map((i) => parcel(i, { collected_by: "jyt" })))
    expect(b.shipping_amount).toBe(0)
    expect(b.lines.filter((l) => l.type === "shipping")).toHaveLength(0)
    expect(b.empty).toBe(true)
  })

  it("never bills a parcel labelled before the notice date", () => {
    const b = bill({ shipments: [1, 2, 3, 4, 5, 6, 7].map((i) => parcel(i, { recorded_at: "2026-12-12T00:00:00Z" })) })
    expect(b.shipping_amount).toBe(0)
    expect(b.skipped.some((s) => s.reason === "parcel before shipping was billed")).toBe(true)
  })

  it("leaves out parcels from another month", () => {
    const b = jan([parcel(1, { recorded_at: "2027-02-03T00:00:00Z" })])
    expect(b.lines).toHaveLength(0)
  })

  it("converts a foreign-currency courier cost, and skips it with no rate", () => {
    const six = [1, 2, 3, 4, 5].map((i) => parcel(i))
    expect(jan([...six, parcel(6, { amount: 2, currency_code: "eur" })]).shipping_amount).toBe(180)
    const b = jan([...six, parcel(6, { amount: 2, currency_code: "usd" })])
    expect(b.shipping_amount).toBe(0)
    expect(b.skipped.find((s) => s.id === "ful_6")?.reason).toBe("no rate for usd")
  })
})
