import { chosenOptionIds, isCashAtSellerPickup, isHandCash, type PickupOption } from "../pickup-cash"

const CASH = { provider_id: "pp_system_default", data: {} }
const order = (over: Record<string, any> = {}, ...payments: any[]) => ({
  id: "o1",
  payment_collections: [{ payments: payments.length ? payments : [CASH] }],
  shipping_methods: [{ shipping_option_id: "own" }],
  ...over,
})
const options = new Map<string, PickupOption>([
  ["own", { is_pickup: true, location_ids: ["sloc_shop"] }],
  ["jyt", { is_pickup: true, location_ids: ["sloc_jyt"] }],
  ["gone", { is_pickup: true, location_ids: [] }],
  ["courier", { is_pickup: false, location_ids: ["sloc_shop"] }],
])
const mine = new Set(["sloc_shop"])
const seller = (o: any) => isCashAtSellerPickup(o, options, mine, new Set(["m2"]))

describe("cash taken at the seller's own pickup point", () => {
  it("collected at their place, paid in cash: the seller has the money", () => {
    expect(seller(order())).toBe(true)
  })

  it("courier cash on delivery is not, even with the seller's own courier", () => {
    expect(seller(order({ shipping_methods: [{ shipping_option_id: "courier" }], metadata: { payment_mode: "cod" } }))).toBe(false)
  })

  it("does not believe a payment_mode the buyer could have written", () => {
    expect(seller(order({ metadata: { payment_mode: "cod" } }))).toBe(true)
  })

  it("a delivery with a payment staff recorded by hand stays as it was", () => {
    const byStaff = { ...CASH, captures: [{ created_by: "user_1" }] }
    expect(seller(order({ shipping_methods: [{ shipping_option_id: "courier" }] }, byStaff))).toBe(false)
  })

  it("cash taken at JYT's pickup point is JYT's", () => {
    expect(seller(order({ shipping_methods: [{ shipping_option_id: "jyt" }] }))).toBe(false)
  })

  it("a PayU link paid to JYT is not cash, at checkout or for the balance", () => {
    expect(isHandCash(order({}, { ...CASH, metadata: { external_payment: { txnid: "t" } } }))).toBe(false)
    expect(isHandCash(order({}, { ...CASH, captures: [{ created_by: "payu_link" }] }))).toBe(false)
  })

  it("part paid online: not all of it is the seller's cash", () => {
    expect(seller(order({}, CASH, { provider_id: "pp_payu_payu", data: { txnid: "t" } }))).toBe(false)
    expect(seller(order({}, CASH, { provider_id: "pp_payu_payu", canceled_at: "2026-12-01" }))).toBe(true)
  })

  it("nothing paid, no shipping method, or an option it cannot read: not claimed", () => {
    expect(seller({ ...order(), payment_collections: [] })).toBe(false)
    expect(seller(order({ shipping_methods: [] }))).toBe(false)
    expect(seller(order({ shipping_methods: [{ shipping_option_id: null }] }))).toBe(false)
    expect(seller(order({ shipping_methods: [{ shipping_option_id: "unknown" }] }))).toBe(false)
  })

  it("a pickup point removed since is read from the handover, and never guessed", () => {
    const shipping_methods = [{ shipping_option_id: "gone" }]
    expect(seller(order({ shipping_methods }))).toBe(false)
    expect(seller(order({ shipping_methods, fulfillments: [{ location_id: "sloc_shop" }] }))).toBe(true)
    expect(seller(order({ shipping_methods, fulfillments: [{ location_id: "sloc_jyt" }] }))).toBe(false)
    expect(seller(order({ shipping_methods, fulfillments: [{ location_id: "sloc_shop", canceled_at: "2026-12-01" }] }))).toBe(false)
  })

  it("part pickup, part courier is a delivery; a courier RETURN later is not", () => {
    const both = [{ shipping_option_id: "own" }, { shipping_option_id: "courier" }]
    expect(seller(order({ shipping_methods: both }))).toBe(false)
    const returned = [{ id: "m1", shipping_option_id: "own" }, { id: "m2", shipping_option_id: "courier" }]
    expect(chosenOptionIds({ shipping_methods: returned }, new Set(["m2"]))).toEqual(["own"])
    expect(seller(order({ shipping_methods: returned }))).toBe(true)
  })
})
