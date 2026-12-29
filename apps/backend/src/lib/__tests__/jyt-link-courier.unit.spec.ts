/**
 * Cash on delivery on a dedicated server: always JYT's Delhivery over the
 * link, never the partner's own account, and no fallback of any kind.
 */
import { LinkBookSchema, LinkCodSchema, LinkPickupSchema } from "../../api/link/shipping/validators"
import DelhiveryFulfillmentService from "../../modules/shipping-providers/delhivery/service"
import { createDelhiveryStubFetch } from "../../modules/shipping-providers/delhivery/stub-fetch"
import { delhiveryCodForPin } from "../cod/courier-cod"
import { isLinkConfigured, JytLinkError, linkRequest } from "../jyt-link"
import { askLinkCod, JytLinkCourier, linkCourierForCod } from "../jyt-link-courier"
import { ownCourierAccountForOrder, resolveShippingProviderForOrder, resolveShippingProviderForShipment } from "../partner-courier-account"

jest.mock("../jyt-link", () => ({
  ...jest.requireActual("../jyt-link"),
  isLinkConfigured: jest.fn(() => true),
  linkRequest: jest.fn(),
}))
const link = linkRequest as unknown as jest.Mock
const linked = isLinkConfigured as unknown as jest.Mock

const profile = process.env.JYT_INSTANCE_PROFILE
beforeEach(() => {
  process.env.JYT_INSTANCE_PROFILE = "store"
  linked.mockReset().mockReturnValue(true)
  link.mockReset().mockResolvedValue({ shipment: { id: "lshp_1", awb: "JYTAWB1", carrier: "delhivery" } })
})
afterAll(() => {
  if (profile === undefined) delete process.env.JYT_INSTANCE_PROFILE
  else process.env.JYT_INSTANCE_PROFILE = profile
})

const enc = (s: string) => ({ encrypted: Buffer.from(s).toString("base64") })
const encryption = { decrypt: (d: any) => Buffer.from(d.encrypted, "base64").toString() }
const OWN = {
  id: "sp_own", name: "Delhivery", category: "shipping", status: "active",
  api_config: { provider: "delhivery", mode: "live", api_key_encrypted: enc("TOKEN_OWN") },
  metadata: { partner_id: "partner_a" },
}
const socials = { listSocialPlatforms: jest.fn(async () => [OWN]) }
const container: any = { resolve: (k: string) => ({ socials, encryption })[k] ?? (() => { throw new Error(`no ${k}`) })() }

const COD = { payment_mode: "cod" }
const INPUT: any = {
  reference_id: "ful_1",
  to: { name: "Asha", phone: "9800000001", address_1: "2 Invented Road", city: "Pune", state: "MH", pincode: "411001", country: "IN" },
  items: [{ name: "Stole", quantity: 1, unit_price: 1500 }],
  weight_grams: 400, payment_mode: "cod", cod_amount: 1500,
}
const DOWN = [
  ["down", new TypeError("fetch failed")],
  ["broken", new JytLinkError(502, "<html>nginx</html>")],
] as const

describe("which courier an order's parcel goes on", () => {
  it("cash: JYT's, and the partner's own account is not even looked up", async () => {
    socials.listSocialPlatforms.mockClear()
    for (const carrier of ["delhivery", "shiprocket", "dtdc"]) {
      const out = await resolveShippingProviderForOrder(container, { carrier, order: { metadata: COD } })
      expect(out).toMatchObject({ link: true, account: null })
      expect(out.provider).toBeInstanceOf(JytLinkCourier)
    }
    expect(await ownCourierAccountForOrder(container, { carrier: "delhivery", order: { metadata: COD } })).toBeNull()
    expect(socials.listSocialPlatforms).not.toHaveBeenCalled()
  })
  it("prepaid: their own account", async () => {
    const out = await resolveShippingProviderForOrder(container, { carrier: "delhivery", order: { metadata: null } })
    expect(out).toMatchObject({ link: false, account: { id: "sp_own" } })
    expect(link).not.toHaveBeenCalled()
  })
  it("cash without a link is refused", async () => {
    linked.mockReturnValue(false)
    await expect(resolveShippingProviderForOrder(container, { carrier: "delhivery", order: { metadata: COD } })).rejects.toThrow(/isn't connected to JYT. Nothing was booked/)
    expect(() => linkCourierForCod()).toThrow()
  })
  it("a parcel JYT booked stays JYT's to track and cancel, even without a link now", async () => {
    linked.mockReturnValue(false)
    for (const data of [{ via: "jyt-link" }, { provider_refs: { via: "jyt-link" } }]) {
      expect(await resolveShippingProviderForShipment(container, "delhivery", data)).toBeInstanceOf(JytLinkCourier)
    }
  })
  it("on JYT itself nothing goes over a link", async () => {
    delete process.env.JYT_INSTANCE_PROFILE
    expect(await ownCourierAccountForOrder(container, { carrier: "delhivery", order: { metadata: COD } })).toBeNull()
    await resolveShippingProviderForOrder(container, { carrier: "delhivery", order: { metadata: COD } }).then(
      (o) => expect(o.link).toBe(false),
      () => undefined
    )
    expect(link).not.toHaveBeenCalled()
  })
})

describe("booking over the link", () => {
  it("sends what JYT accepts, and marks the parcel as JYT's", async () => {
    const out = await new JytLinkCourier().createShipment(INPUT)
    const [path, { body }] = link.mock.calls[0]
    expect(path).toBe("/link/shipping/book")
    expect(LinkBookSchema.safeParse(body).success).toBe(true)
    expect(body).toMatchObject({ carrier: "delhivery", reference_id: "ful_1", payment_mode: "cod", cod_amount: 1500 })
    expect(body.from).toBeUndefined()
    expect(out).toMatchObject({ awb: "JYTAWB1", provider_refs: { via: "jyt-link", jyt_link_shipment_id: "lshp_1" } })
  })
  it.each(DOWN)("a link that is %s: one plain sentence, nothing leaked", async (_n, error) => {
    link.mockRejectedValue(error)
    await expect(new JytLinkCourier().createShipment(INPUT)).rejects.toThrow(
      "JYT couldn't book this cash on delivery parcel, and nothing was booked on your own courier account. JYT isn't answering right now."
    )
  })
  it("JYT's own reason is passed on", async () => {
    link.mockRejectedValue(new JytLinkError(400, "No ship-from address."))
    await expect(new JytLinkCourier().createShipment(INPUT)).rejects.toThrow(/No ship-from address\.$/)
  })
  it("no cash to collect, or an answer without a tracking number, is no booking", async () => {
    for (const cod_amount of [0, undefined, -1, NaN]) {
      await expect(new JytLinkCourier().createShipment({ ...INPUT, cod_amount })).rejects.toThrow(/no cash to collect/)
    }
    expect(link).not.toHaveBeenCalled()
    link.mockResolvedValue({ shipment: { id: "lshp_1" } })
    await expect(new JytLinkCourier().createShipment(INPUT)).rejects.toThrow(/won't be booked twice/)
  })
  it("JYT refuses cash on any other courier, and unknown fields", () => {
    const body = { carrier: "delhivery", reference_id: "f", to: INPUT.to, items: INPUT.items, weight_grams: 1, payment_mode: "cod", cod_amount: 5 }
    expect(LinkBookSchema.safeParse(body).success).toBe(true)
    expect(LinkBookSchema.safeParse({ ...body, carrier: "shiprocket" }).success).toBe(false)
    expect(LinkBookSchema.safeParse({ ...body, carrier: "shiprocket", payment_mode: "prepaid", cod_amount: undefined }).success).toBe(true)
    expect(LinkBookSchema.safeParse({ ...body, partner_id: "partner_b" }).success).toBe(false)
    expect(LinkPickupSchema.safeParse({ awb: "1", pickup_date: "2026-12-30", pickup_time: "14:00", partner_id: "x" }).success).toBe(false)
    expect(LinkCodSchema.safeParse({ pincode: "0" }).success).toBe(false)
  })
})

describe("cash at checkout", () => {
  const YES = { ready: true, serviceable: true, cod: true }
  it("only a clear yes from JYT", async () => {
    for (const [answer, want] of [
      [YES, true], [{ ...YES, cod: false }, false], [{ ...YES, serviceable: false }, false], [{ ...YES, ready: false }, false],
      [{ ...YES, cod: null }, false], [{}, null], [null, null],
    ] as const) {
      link.mockResolvedValue(answer)
      expect([answer, await delhiveryCodForPin(container, "411001")]).toEqual([answer, want])
    }
    expect(link.mock.calls[0][0]).toBe("/link/shipping/cod?pincode=411001")
  })
  it.each(DOWN)("no cash while the link is %s, nor without one", async (_n, error) => {
    link.mockRejectedValue(error)
    expect(await delhiveryCodForPin(container, "411001")).toBeNull()
    linked.mockReturnValue(false)
    link.mockClear().mockResolvedValue(YES)
    expect(await delhiveryCodForPin(container, "411001")).toBeNull()
    expect(link).not.toHaveBeenCalled()
  })
  it("a link that hangs does not hold checkout up", async () => {
    expect(await askLinkCod("411001", { timeoutMs: 20, request: (() => new Promise(() => undefined)) as any })).toBeNull()
  })
})

describe("the direct Delhivery option on a dedicated server", () => {
  const LOCATION = { id: "sloc_shop0001", name: "Shop", metadata: null, address: { phone: "9800000000", postal_code: "176215", address_1: "1 Invented Lane", city: "Testpur", province: "HP" } }
  const ORDER: any = {
    id: "order_1", display_id: 1, total: 1500, currency_code: "inr", metadata: COD,
    items: [{ id: "li_1", unit_price: 1500, quantity: 1, variant: { weight: 400 } }],
    shipping_address: { first_name: "Asha", phone: "9800000001", address_1: "2 Invented Road", city: "Pune", province: "MH", postal_code: "411001", country_code: "in" },
  }
  const service = () => {
    const tokens: string[] = []
    const stub = createDelhiveryStubFetch()
    const svc = new DelhiveryFulfillmentService(
      { logger: { info() {}, warn() {}, error() {}, debug() {} }, encryption, socials, query: { graph: async () => ({ data: [LOCATION] }) } } as any,
      { partner_credentials_only: true, fetchImpl: async (u: string, i: any) => { tokens.push(String(i?.headers?.Authorization)); return stub(u, i) } } as any
    )
    const book = (order: any) => svc.createFulfillment({}, [{ line_item_id: "li_1", title: "Stole", quantity: 1 }] as any, order, { id: "ful_1", location_id: LOCATION.id } as any)
    return { svc, tokens, book }
  }
  it("cash goes to JYT; prepaid stays on their account", async () => {
    const { tokens, book, svc } = service()
    const { data } = (await book(ORDER)) as any
    expect(data).toMatchObject({ waybill: "JYTAWB1", via: "jyt-link", jyt_link_shipment_id: "lshp_1" })
    expect(tokens).toEqual([])
    link.mockResolvedValue({ canceled: true })
    await svc.cancelFulfillment({ data } as any)
    expect(link).toHaveBeenLastCalledWith("/link/shipping/cancel", { body: { awb: "JYTAWB1" } })
    expect(tokens).toEqual([])

    link.mockClear()
    await book({ ...ORDER, metadata: null })
    expect([...new Set(tokens)]).toEqual(["Token TOKEN_OWN"])
    expect(link).not.toHaveBeenCalled()
  })
  it("a missing or failing link books nothing on their account", async () => {
    for (const [, error] of DOWN) {
      const { tokens, book } = service()
      link.mockRejectedValue(error)
      await expect(book(ORDER)).rejects.toThrow(/nothing was booked on your own courier account/)
      expect(tokens).toEqual([])
    }
    const { tokens, book } = service()
    linked.mockReturnValue(false)
    await expect(book(ORDER)).rejects.toThrow(/isn't connected to JYT/)
    expect(tokens).toEqual([])
  })
})
