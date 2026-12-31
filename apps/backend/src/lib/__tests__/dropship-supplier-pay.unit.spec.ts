import {
  DEFAULT_SUPPLIER_PAY,
  lineGoodsValue,
  normalizeSupplierPayRule,
  readSupplierPaySnapshot,
  supplierPayForLine,
  supplierPayRuleOf,
  paymentCollectedBy,
} from "../dropship-supplier-pay"

describe("#2732 drop-ship supplier pay", () => {
  describe("normalizeSupplierPayRule", () => {
    it("no rule → the seller keeps 20%", () => {
      expect(normalizeSupplierPayRule(undefined)).toEqual({ mode: "cut", cut_percent: 20 })
      expect(DEFAULT_SUPPLIER_PAY).toEqual({ mode: "cut", cut_percent: 20 })
    })
    it("a cut between 15 and 20 is kept", () => {
      expect(normalizeSupplierPayRule({ mode: "cut", cut_percent: 15 })).toEqual({ mode: "cut", cut_percent: 15 })
      expect(normalizeSupplierPayRule({ mode: "cut", cut_percent: "17.5" })).toEqual({ mode: "cut", cut_percent: 17.5 })
    })
    it("a cut outside 15–20 is refused", () => {
      expect(() => normalizeSupplierPayRule({ mode: "cut", cut_percent: 14 })).toThrow(/between 15% and 20%/)
      expect(() => normalizeSupplierPayRule({ mode: "cut", cut_percent: 21 })).toThrow(/between 15% and 20%/)
    })
    it("a fixed price must be above zero", () => {
      expect(normalizeSupplierPayRule({ mode: "fixed", amount: 850 })).toEqual({ mode: "fixed", amount: 850 })
      expect(() => normalizeSupplierPayRule({ mode: "fixed", amount: 0 })).toThrow(/price per piece/)
    })
    it("an unknown mode is refused", () => {
      expect(() => normalizeSupplierPayRule({ mode: "share" })).toThrow()
    })
  })

  it("supplierPayRuleOf reads the product's drop-ship state, defaulting when absent or broken", () => {
    const state = { supplier_partner_id: "p", location_id: "l" }
    expect(supplierPayRuleOf({ dropship: state })).toEqual(DEFAULT_SUPPLIER_PAY)
    expect(supplierPayRuleOf({ dropship: { ...state, supplier_pay: { mode: "fixed", amount: 500 } } })).toEqual({
      mode: "fixed",
      amount: 500,
    })
    expect(supplierPayRuleOf({ dropship: { ...state, supplier_pay: { mode: "cut", cut_percent: 90 } } })).toEqual(
      DEFAULT_SUPPLIER_PAY
    )
  })

  describe("lineGoodsValue (what the buyer paid for the goods)", () => {
    it("price × quantity", () => {
      expect(lineGoodsValue({ unit_price: 1000, quantity: 2 })).toBe(2000)
    })
    it("less discounts", () => {
      expect(lineGoodsValue({ unit_price: 1000, quantity: 2, adjustments: [{ amount: 300 }] })).toBe(1700)
    })
    it("less tax when the price included it", () => {
      expect(
        lineGoodsValue({ unit_price: 1050, quantity: 1, is_tax_inclusive: true, tax_lines: [{ rate: 5 }] })
      ).toBe(1000)
    })
    it("tax-exclusive price is already ex tax", () => {
      expect(lineGoodsValue({ unit_price: 1000, quantity: 1, tax_lines: [{ rate: 5 }] })).toBe(1000)
    })
  })

  describe("supplierPayForLine", () => {
    const item = { id: "ordli_1", product_id: "prod_1", product_title: "Kantha quilt", quantity: 2, unit_price: 2500 }
    it("20% cut on ₹5,000 → ₹4,000", () => {
      expect(supplierPayForLine(item, { mode: "cut", cut_percent: 20 }, 1)).toMatchObject({
        goods_value: 5000,
        amount: 4000,
        quantity: 2,
      })
    })
    it("15% cut → ₹4,250", () => {
      expect(supplierPayForLine(item, { mode: "cut", cut_percent: 15 }, 1).amount).toBe(4250)
    })
    it("a USD order converts the supplier's share to rupees", () => {
      // $60 × 2, 20% cut → $96 → ₹8,064 at 84
      const usd = { ...item, unit_price: 60 }
      expect(supplierPayForLine(usd, { mode: "cut", cut_percent: 20 }, 84).amount).toBe(8064)
    })
    it("fixed ₹1,800 a piece × 2 → ₹3,600, whatever the price", () => {
      expect(supplierPayForLine(item, { mode: "fixed", amount: 1800 }, 84)).toMatchObject({
        goods_value: null,
        amount: 3600,
      })
    })
  })

  it("readSupplierPaySnapshot only accepts a snapshot with lines", () => {
    expect(readSupplierPaySnapshot(null)).toBeNull()
    expect(readSupplierPaySnapshot({ dropship_supplier_pay: { total: 5 } })).toBeNull()
    expect(readSupplierPaySnapshot({ dropship_supplier_pay: { total: 5, lines: [] } })).toMatchObject({ total: 5 })
  })
})

describe("paymentCollectedBy", () => {
  const order = (...payments: any[]) => ({ payment_collections: [{ payments }] })

  it("JYT's own gateway → jyt", () => {
    expect(paymentCollectedBy(order({ provider_id: "pp_payu_payu", data: { txnid: "t1" } }), "ours")).toBe("jyt")
    expect(paymentCollectedBy(order({ provider_id: "pp_system_default", data: {} }), "ours")).toBe("jyt")
    expect(paymentCollectedBy(order({ data: { btcpay_store_id: "ours" } }), "ours")).toBe("jyt")
    expect(paymentCollectedBy({}, "ours")).toBe("jyt")
  })

  it("the seller's own PayU key, Stripe Connect account or BTCPay store → seller", () => {
    expect(paymentCollectedBy(order({ data: { partner_merchant_key: "k" } }), "ours")).toBe("seller")
    expect(paymentCollectedBy(order({ data: { connect_account_id: "acct_1" } }), "ours")).toBe("seller")
    expect(paymentCollectedBy(order({ data: { btcpay_store_id: "theirs" } }), "ours")).toBe("seller")
  })

  it("cash at the seller's own pickup point → seller; any other cash → jyt", () => {
    const cash = order({ provider_id: "pp_system_default", data: {} })
    expect(paymentCollectedBy(cash, "ours", true)).toBe("seller")
    expect(paymentCollectedBy({ ...cash, metadata: { payment_mode: "cod" } }, "ours", false)).toBe("jyt")
  })

  it("ignores a canceled payment", () => {
    expect(
      paymentCollectedBy(order({ canceled_at: "2026-12-01", data: { partner_merchant_key: "k" } }, { data: {} }), "ours")
    ).toBe("jyt")
  })
})

describe("a maker order from a dedicated instance, as a payout row (#3062)", () => {
  const { linkMakerPayableRow } = require("../dropship-supplier-pay")
  const ROW = {
    id: "lmo_1",
    partner_id: "ptr_sila",
    instance_audience: "sila-api.example.com",
    reference_id: "order_1",
    display_ref: "#1001",
    maker_partner_id: "ptr_maker",
    status: "shipped",
    maker_paid_by: "jyt",
    ship_to: {},
    lines: [{ item_id: "lmi_1", title: "Quilt", quantity: 2, unit_price: 2000, amount: 4000 }],
    maker_pay: 4000,
    courier_estimate: 200,
    held_amount: 0,
    awb: "D123",
    shipped_at: "2026-12-26T09:00:00.000Z",
  }

  it("JYT pays the maker: the agreed pay is owed, less what is already on payouts", () => {
    expect(linkMakerPayableRow(ROW, "Sila", 0)).toMatchObject({
      source: "link",
      order_id: "lmo_1",
      display_ref: "#1001",
      seller_name: "Sila",
      awb: "D123",
      status: "shipped",
      amount: 4000,
      claimed: 0,
      payable: 4000,
      locked: true,
      collected_by: "jyt",
      lines: [{ title: "Quilt", quantity: 2, amount: 4000, rule: { mode: "fixed", amount: 2000 } }],
    })
    expect(linkMakerPayableRow(ROW, "Sila", 1500).payable).toBe(2500)
    expect(linkMakerPayableRow(ROW, "Sila", 9000).payable).toBe(0)
  })

  it("the seller paid the maker directly: JYT owes nothing, whatever the order is worth", () => {
    expect(linkMakerPayableRow({ ...ROW, maker_paid_by: "partner" }, "Sila", 0)).toMatchObject({
      amount: 4000,
      payable: 0,
      collected_by: "seller",
    })
  })

  it("never carries the courier cost or what the seller's balance held", () => {
    const text = JSON.stringify(linkMakerPayableRow({ ...ROW, courier_estimate: 777, held_amount: 888, charged_amount: 999 }, "Sila", 0))
    for (const n of ["777", "888", "999"]) expect(text).not.toContain(n)
  })
})
