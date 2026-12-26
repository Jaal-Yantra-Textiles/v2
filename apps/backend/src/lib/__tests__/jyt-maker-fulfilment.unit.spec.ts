import { JytLinkError } from "../jyt-link"
import {
  linkPayuTxnidOf,
  makerLinesOf,
  makerOrderRequest,
  makerShippingSummary,
  productMakerItem,
  stateAfterSend,
  type MakerOrderState,
} from "../jyt-maker-fulfilment"

const ORDER = {
  id: "order_1",
  display_id: 42,
  items: [
    { product_id: "prod_quilt", detail: { quantity: 2 } },
    { product_id: "prod_quilt", quantity: 1 },
    { product_id: "prod_scarf", detail: { quantity: 1 } },
  ],
  shipping_address: {
    first_name: "Quilt",
    last_name: "Buyer",
    address_1: "4 Lal Chowk",
    address_2: "",
    city: "Srinagar",
    province: "JK",
    postal_code: "190002",
    country_code: "in",
    phone: "+919000000001",
  },
}
const MARKS = new Map([["prod_quilt", "lmi_quilt"]])

describe("on the instance: which lines a JYT maker ships", () => {
  it("adds up the lines of one agreement and notices the seller's own lines", () => {
    expect(makerLinesOf(ORDER, MARKS)).toEqual({ lines: [{ item_id: "lmi_quilt", quantity: 3 }], mixed: true })
    expect(makerLinesOf(ORDER, new Map([...MARKS, ["prod_scarf", "lmi_scarf"]]))).toEqual({
      lines: [
        { item_id: "lmi_quilt", quantity: 3 },
        { item_id: "lmi_scarf", quantity: 1 },
      ],
      mixed: false,
    })
  })

  it("an order with no marked product has nothing for JYT", () => {
    expect(makerLinesOf(ORDER, new Map())).toEqual({ lines: [], mixed: false })
  })
})

describe("on the instance: what is sent to JYT", () => {
  it("sends the order id, the address and the lines; never a price, a maker or the buyer's email", () => {
    const body = makerOrderRequest({ ...ORDER, email: "buyer@x.test" }, [{ item_id: "lmi_quilt", quantity: 3 }])
    expect(body).toEqual({
      reference_id: "order_1",
      display_ref: "#42",
      to: { name: "Quilt Buyer", phone: "+919000000001", address_1: "4 Lal Chowk", city: "Srinagar", state: "JK", pincode: "190002", country: "in" },
      lines: [{ item_id: "lmi_quilt", quantity: 3 }],
    })
    expect(JSON.stringify(body)).not.toMatch(/buyer@x.test|unit_price|maker_partner_id/)
  })

  it("names a buyer payment only when it went through JYT's PayU", () => {
    const paid = (provider_id: string) => ({ payment_collections: [{ payments: [{ provider_id, data: { txnid: "tx9" } }] }] })
    expect(linkPayuTxnidOf(paid("pp_jyt-link-payu_jyt-link-payu"))).toBe("tx9")
    expect(linkPayuTxnidOf(paid("pp_stripe_stripe"))).toBeUndefined()
    expect(linkPayuTxnidOf(ORDER)).toBeUndefined()
    expect(makerOrderRequest({ ...ORDER, ...paid("pp_jyt-link-payu_jyt-link-payu") }, []).payment_txnid).toBe("tx9")
  })
})

describe("on the instance: the order as its own outbox", () => {
  const HUB = { id: "lmo_1", maker_partner_id: "ptr_m", status: "awaiting_funds", maker_paid_by: "partner", needs: 150 }

  it("JYT took it: sent, with what JYT said", () => {
    const s = stateAfterSend(null, { orders: [HUB] }, false, "2026-12-26T10:00:00.000Z")
    expect(s).toMatchObject({ state: "sent", attempts: 1, last_error: null, sent_at: "2026-12-26T10:00:00.000Z" })
    expect(s.orders).toEqual([expect.objectContaining({ id: "lmo_1", status: "awaiting_funds", needs: 150, awb: null })])
  })

  it.each([
    ["JYT is down", new Error("fetch failed")],
    ["JYT answers 500", new JytLinkError(500, "boom")],
    ["the token was refused", new JytLinkError(401, "expired")],
    ["too many requests", new JytLinkError(429, "slow down")],
  ])("%s: stays pending, to be tried again", (_n, error) => {
    const s = stateAfterSend({ attempts: 3 } as MakerOrderState, { error }, false)
    expect(s).toMatchObject({ state: "pending", attempts: 4 })
    expect(s.last_error).toBeTruthy()
  })

  it.each([400, 404, 422])("JYT answers %s: refused, because trying again would get the same answer", (status) => {
    const s = stateAfterSend(null, { error: new JytLinkError(status, "Rug is paused") }, false)
    expect(s).toMatchObject({ state: "refused", last_error: "Rug is paused" })
  })
})

describe("on the instance: what the seller is told", () => {
  const state = (orders: any[]): MakerOrderState => ({
    state: "sent",
    attempts: 1,
    last_error: null,
    last_tried_at: null,
    sent_at: "x",
    checked_at: "x",
    mixed: false,
    orders,
  })
  const hub = (o: any) => ({ id: "lmo_1", maker_partner_id: "m", maker_paid_by: "partner", maker_paid_confirmed_at: null, needs: 0, carrier: null, awb: null, tracking_url: null, ...o })

  it("an order with no maker lines says so and nothing else", () => {
    expect(makerShippingSummary(null)).toEqual({ ships_from_maker: false })
  })

  it("waiting for balance: how much is needed, and not yet 'pay the maker'", () => {
    expect(makerShippingSummary(state([hub({ status: "awaiting_funds", needs: 150 }), hub({ status: "awaiting_funds", needs: 90.5 })]))).toMatchObject({
      waiting_for_balance: true,
      balance_needed: 240.5,
      pay_the_maker: false,
    })
  })

  it("released and the seller pays the maker: pay them, until their label says they were paid", () => {
    expect(makerShippingSummary(state([hub({ status: "released" })]))).toMatchObject({ waiting_for_balance: false, pay_the_maker: true })
    expect(
      makerShippingSummary(state([hub({ status: "label_booked", maker_paid_confirmed_at: "2026-12-26T10:00:00Z", awb: "D1" })]))
    ).toMatchObject({ pay_the_maker: false })
  })

  it("JYT pays the maker: never 'pay the maker'", () => {
    expect(makerShippingSummary(state([hub({ status: "released", maker_paid_by: "jyt" })]))).toMatchObject({ pay_the_maker: false })
  })
})

describe("on the instance: a product's mark", () => {
  it("reads the agreement id, and nothing from an unmarked or cleared product", () => {
    expect(productMakerItem({ jyt_maker_item_id: "lmi_1", jyt_maker_item: { title: "Quilt", maker_partner_id: "ptr_m" } })).toEqual({
      item_id: "lmi_1",
      title: "Quilt",
      maker_partner_id: "ptr_m",
    })
    expect(productMakerItem({ jyt_maker_item_id: null, jyt_maker_item: null })).toBeNull()
    expect(productMakerItem(undefined)).toBeNull()
  })
})

describe("on the instance: cash on delivery", () => {
  const ORDER = {
    id: "order_cod",
    display_id: 7,
    total: 2499.5,
    metadata: { payment_mode: "cod" },
    shipping_address: { first_name: "A", last_name: "B", phone: "9", address_1: "x", city: "c", province: "p", postal_code: "190002", country_code: "in" },
  }
  const LINES = [{ item_id: "lmi_1", quantity: 1 }]

  it("sends what the parcel must collect: the order's total", () => {
    expect(makerOrderRequest(ORDER, LINES)).toMatchObject({ cod_amount: 2499.5 })
    expect(makerOrderRequest({ ...ORDER, total: { value: "1200" } }, LINES)).toMatchObject({ cod_amount: 1200 })
  })

  it("a paid order sends no cash amount, whatever its total", () => {
    expect(makerOrderRequest({ ...ORDER, metadata: {} }, LINES)).not.toHaveProperty("cod_amount")
    expect(makerOrderRequest({ ...ORDER, metadata: null }, LINES)).not.toHaveProperty("cod_amount")
  })
})
