import { readPaidOutside } from "../dropship-supplier-pay"
import { applyPaidOutside } from "../seller-store-settlement"

const WOVEN = "01FAKE01580000000000000158"

describe("money paid to a drop-ship maker outside JYT", () => {
  // The record on Kamala's order #5024 (prod, 2026-12-03), verbatim shape.
  const kamala = {
    supplier_payment: {
      item: "Kantha quilt WOVFAB0159 x1",
      amount: 5664,
      method: "bank_transfer",
      paid_by: "Saransh Sharma (producer, paid directly)",
      paid_on: "2026-12-03",
      reference: "CT0ANEEKH5",
      currency_code: "inr",
      supplier_partner_id: WOVEN,
    },
  }

  it("reads the record on Kamala's order; unstated party = JYT (the cautious reading)", () => {
    expect(readPaidOutside(kamala, WOVEN)).toEqual([
      { partner_id: WOVEN, amount: 5664, paid_by_party: "jyt", reference: "CT0ANEEKH5", paid_on: "2026-12-03" },
    ])
    expect(readPaidOutside(kamala, "someone_else")).toEqual([])
  })

  it("skips non-INR, zero and maker-less records; accepts a list", () => {
    expect(
      readPaidOutside({
        supplier_payment: [
          { amount: 10, currency_code: "usd", supplier_partner_id: WOVEN },
          { amount: 0, supplier_partner_id: WOVEN },
          { amount: 100 },
          { amount: 200, supplier_partner_id: WOVEN, paid_by_party: "seller" },
        ],
      })
    ).toEqual([{ partner_id: WOVEN, amount: 200, paid_by_party: "seller", reference: null, paid_on: null }])
    expect(readPaidOutside(null)).toEqual([])
  })

  const pay = () => new Map([["l1", 3000], ["l2", 1000], ["other", 500]])
  const makerOf = new Map([["l1", WOVEN], ["l2", WOVEN], ["other", "maker_b"]])

  it("paid by JYT, more than computed: the seller's share loses what the maker actually got", () => {
    const out = applyPaidOutside(pay(), makerOf, readPaidOutside({ supplier_payment: { amount: 5000, supplier_partner_id: WOVEN } }))
    expect(out.get("l1")! + out.get("l2")!).toBe(5000)
    expect(out.get("l1")).toBe(3750)
    expect(out.get("other")).toBe(500)
  })

  it("paid by JYT, less than computed: the computed pay stands", () => {
    const out = applyPaidOutside(pay(), makerOf, readPaidOutside({ supplier_payment: { amount: 100, supplier_partner_id: WOVEN } }))
    expect([...out.entries()]).toEqual([...pay().entries()])
  })

  it("paid by the seller: nothing for that maker comes off the seller's share", () => {
    const out = applyPaidOutside(
      pay(),
      makerOf,
      readPaidOutside({ supplier_payment: { amount: 5664, supplier_partner_id: WOVEN, paid_by_party: "seller" } })
    )
    expect(out.get("l1")).toBe(0)
    expect(out.get("l2")).toBe(0)
    expect(out.get("other")).toBe(500)
  })
})
