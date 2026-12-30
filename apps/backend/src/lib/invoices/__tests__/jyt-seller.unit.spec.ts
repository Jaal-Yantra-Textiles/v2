import { moneyBlockers, partnerTaxNumberBlocker } from "../jyt-seller"

const pay = (over: any = {}) => ({
  provider_id: "pp_payu_payu",
  amount: 2100,
  data: {},
  captured_at: "2026-12-01",
  captures: [],
  refunds: [],
  ...over,
})
const order = (payments: any[], metadata: any = null, total = 2100) => ({
  total,
  payment_collections: [{ id: "pc_1", metadata, payments }],
})
const cash = (by: string | null) => pay({ provider_id: "pp_system_default", captures: by === null ? [] : [{ created_by: by }] })

describe("the partner's tax number", () => {
  it.each([
    [{ tax_id: null }, null],
    [{ tax_id: "  " }, null],
    [{ tax_id: "ABCDE1234F", tax_id_type: "PAN" }, null],
    [{ tax_id: "29ABCDE1234F1Z5" }, "own GST number"],
    [{ tax_id: " 29abcde1234f1z5 ", tax_id_type: "PAN" }, "own GST number"],
    [{ tax_id: "typo", tax_id_type: "GSTIN" }, "own GST number"],
    [{ tax_id: "12-345", tax_id_type: "EIN" }, "cannot tell"],
  ])("%j → %s", (partner: any, expected) => {
    const got = partnerTaxNumberBlocker(partner)
    if (expected === null) expect(got).toBeNull()
    else {
      expect(got).toContain(expected)
      expect(got).not.toContain("ABCDE1234F")
    }
  })
})

describe("did JYT collect all the money", () => {
  it("paid in full into JYT's account: nothing in the way", () => {
    expect(moneyBlockers(order([pay()]))).toEqual([])
  })
  it.each([
    ["the partner's PayU", order([pay({ data: { partner_merchant_key: "k" } })]), "partner collected"],
    ["the partner's Stripe", order([pay({ data: { connect_account_id: "acct" } })]), "partner collected"],
    ["half each", order([pay({ amount: 1050 }), pay({ amount: 1050, data: { partner_merchant_key: "k" } })]), "partner collected"],
    ["half paid", order([pay({ amount: 1050 })]), "not fully paid"],
    ["not captured", order([pay({ captured_at: null })]), "not fully paid"],
    ["refunded", order([pay({ refunds: [{ amount: 2100 }] })]), "not fully paid"],
    ["no payment", order([]), "not fully paid"],
    ["nothing to pay", order([], null, 0), "No payment to JYT"],
    ["cash the partner recorded", order([cash("partner_admin_1")]), "recorded by hand"],
    ["cash nobody signed for", order([cash(null)]), "recorded by hand"],
  ])("%s → refused", (_name, o, why) => {
    expect(moneyBlockers(o).join(" ")).toContain(why)
  })
  it("cash JYT staff recorded, or that is on record as with JYT", () => {
    expect(moneyBlockers(order([cash("user_1")]))).toEqual([])
    expect(moneyBlockers(order([cash("apk_1")]))).toEqual([])
    expect(moneyBlockers(order([cash("partner_admin_1")], { cash_held_by: "jyt" }))).toEqual([])
  })
  it("cash at the partner's counter, and a deposit the partner holds", () => {
    expect(moneyBlockers(order([cash("user_1")]), { pickupCash: "seller" }).join(" ")).toContain("partner collected")
    expect(moneyBlockers(order([cash("user_1")]), { pickupCash: "unsure" }).join(" ")).toContain("recorded by hand")
    expect(moneyBlockers(order([pay()]), { deposit: { amount: 100, by: "seller" } }).join(" ")).toContain("partner collected")
    expect(moneyBlockers(order([pay()]), { deposit: { amount: 100, by: "jyt" } })).toEqual([])
  })
})
