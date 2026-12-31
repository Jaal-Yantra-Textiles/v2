import { chosenOptionIds, isCashAtSellerPickup, isHandCash, pickupCashHolder, type PickupOption } from "../pickup-cash"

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
    const paidByLink = { payments: [CASH], metadata: { external_payment: { txnid: "t" } } }
    expect(isHandCash(order({ payment_collections: [paidByLink] }))).toBe(false)
    expect(isHandCash(order({}, { ...CASH, captures: [{ created_by: "payu_link" }] }))).toBe(false)
  })

  it("part paid online: the cash part is still the seller's; the rest is judged on its own", () => {
    const online = { provider_id: "pp_payu_payu", data: { txnid: "t" }, amount: 1000, captured_at: "2026-12-02" }
    expect(seller(order({}, { ...CASH, amount: 2000 }, online))).toBe(true)
    // Cash that was never taken, because the buyer paid online instead.
    expect(seller(order({}, { ...CASH, amount: 1000 }, online))).toBe(false)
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

describe("who holds that cash", () => {
  const SELLER = "partner_1"
  const by = (...authors: Array<string | null>) => ({ ...CASH, captures: authors.map((created_by) => ({ created_by })) })
  const held = (payment: any, over: { cart?: any; collection?: any; order?: any } = {}) =>
    pickupCashHolder(
      { id: "o1", ...over.order, payment_collections: [{ payments: [payment], metadata: over.collection }] },
      SELLER,
      over.cart && { metadata: over.cart }
    )

  it("cash chosen at checkout with nothing recorded, or recorded by the seller: theirs", () => {
    expect(held(CASH)).toBe("seller")
    expect(held(by(SELLER))).toBe("seller")
  })

  it("recorded by staff, by nobody we can name, or by another partner: staff must say", () => {
    for (const p of [by("user_1"), by(null), by("partner_2"), by(SELLER, "user_1"), { ...CASH, captured_at: "2026-12-01" }]) {
      expect(held(p)).toBe("unsure")
    }
  })

  it("the cart says a link placed this order: JYT has it, though the mark is missing", () => {
    expect(held(CASH, { cart: { payu_order_id: "o1" } })).toBeNull()
    expect(held(by(SELLER), { cart: { payu_order_id: "o1" } })).toBeNull()
  })

  it("a key the buyer could have put on the cart never decides, it only asks", () => {
    expect(held(CASH, { cart: { payu_order_id: "o_other" } })).toBe("seller")
    expect(held(CASH, { order: { metadata: { payu_order_id: "o1" } } })).toBe("seller")
    expect(held(CASH, { cart: { payu_claimed_txnids: ["t"] } })).toBe("unsure")
    expect(held(CASH, { order: { metadata: { payu_completed_txnid: "t" } } })).toBe("unsure")
    expect(held(CASH, { cart: { payu_claimed_txnids: [] } })).toBe("seller")
  })

  it("staff's answer settles it", () => {
    expect(held(by("user_1"), { collection: { cash_held_by: "seller" } })).toBe("seller")
    expect(held(by("user_1"), { collection: { cash_held_by: "jyt" } })).toBeNull()
  })

  it("a later payment staff recorded asks again, whatever was said of the first", () => {
    const order = {
      id: "o1",
      payment_collections: [{ payments: [by("user_1")], metadata: { cash_held_by: "seller" } }, { payments: [by("user_1")] }],
    }
    expect(pickupCashHolder(order, SELLER)).toBe("unsure")
  })
})
