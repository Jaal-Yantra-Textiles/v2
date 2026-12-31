/**
 * A partner's own Delhivery account on shared JYT: only their own shop's
 * orders go on it, and what it booked stays with it. Stub transport only.
 */
import DelhiveryFulfillmentService from "../delhivery/service"
import { createDelhiveryStubFetch } from "../delhivery/stub-fetch"
import { DROPSHIP_POINT_KEY, PARTNER_ACCOUNT_REF } from "../partner-shipping-account"
import * as dropship from "../../../lib/dropship"
import { recordDelhiveryCostForFulfillment } from "../../../lib/record-courier-cost"

const mockRetail = jest.fn()
jest.mock("../../partner_billing/resolve-retail-partner", () => ({
  resolveRetailPartnerId: (...a: any[]) => mockRetail(...a),
}))

const enc = (s: string) => ({ encrypted: Buffer.from(s).toString("base64") })
const encryption = {
  decrypt: (d: any) => {
    if (!d?.encrypted) throw new Error("unreadable")
    return Buffer.from(d.encrypted, "base64").toString()
  },
}
const row = (id: string, partner: string | null, token: string, over: any = {}) => ({
  id, name: "Delhivery", category: "shipping", status: "active",
  api_config: { provider: "delhivery", mode: "live", api_key_encrypted: enc(token) },
  metadata: partner ? { partner_id: partner } : null,
  ...over,
})
const A = row("sp_a", "partner_a", "TOKEN_A")
const B = row("sp_b", "partner_b", "TOKEN_B")
const JYT = row("sp_jyt", null, "TOKEN_JYT_ROW")
const LOCATION = {
  id: "sloc_shop0001", name: "Shop", metadata: null as any,
  address: { phone: "9800000000", postal_code: "176215", address_1: "1 Invented Lane", city: "Dharamshala", province: "HP" },
}

function setup(rows: any[], over: { location?: any; fail?: (url: string, auth: string) => boolean } = {}) {
  const calls: { url: string; auth: string; body: string }[] = []
  const stub = createDelhiveryStubFetch()
  const fetchImpl = async (url: string, init?: any) => {
    const auth = String(init?.headers?.Authorization ?? "")
    calls.push({ url, auth, body: String(init?.body ?? "") })
    if (over.fail?.(url, auth)) return { ok: false, status: 401, json: async () => ({}), text: async () => "no" }
    return stub(url, init)
  }
  const logger: any = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
  const match = (r: any, f: any) => Object.entries(f).every(([k, v]) => r[k] === v)
  const svc = new DelhiveryFulfillmentService(
    {
      logger, encryption,
      socials: { listSocialPlatforms: async (f: any) => rows.filter((r) => match(r, f)) },
      query: { graph: async () => ({ data: [over.location ?? LOCATION] }) },
    } as any,
    { api_token: "TOKEN_JYT", fetchImpl } as any
  )
  const tokens = () => [...new Set(calls.map((c) => c.auth.replace("Token ", "")))]
  return { svc, calls, tokens, logger }
}
const ORDER: any = {
  id: "order_1", display_id: 1, sales_channel_id: "sc_a", metadata: null, total: 1500, currency_code: "inr",
  shipping_address: { first_name: "Asha", phone: "9800000001", address_1: "2 Invented Road", city: "Pune", province: "MH", postal_code: "411001", country_code: "in" },
}
const book = (svc: any, order = ORDER) =>
  svc.createFulfillment({}, [{ title: "Stole", quantity: 1 }], order, { location_id: LOCATION.id })

const env = process.env.JYT_INSTANCE_PROFILE
beforeEach(() => {
  delete process.env.JYT_INSTANCE_PROFILE
  mockRetail.mockReset().mockImplementation(async (_c: any, sc: string) =>
    ({ sc_a: "partner_a", sc_b: "partner_b", sc_c: "partner_c" })[sc] ?? null)
})
afterAll(() => {
  if (env !== undefined) process.env.JYT_INSTANCE_PROFILE = env
})

describe("booking", () => {
  it("an order of the partner's shop: their token for every call, marked with their account", async () => {
    const { svc, tokens, calls } = setup([JYT, B, A])
    const { data } = await book(svc)
    expect(tokens()).toEqual(["TOKEN_A"])
    expect(calls.some((c) => /clientwarehouse/.test(c.url))).toBe(true)
    expect(data.provider_refs).toEqual({ [PARTNER_ACCOUNT_REF]: "sp_a" })
    expect(JSON.stringify(data)).not.toContain("TOKEN_A")
  })
  it.each([
    ["another shop without an account", { ...ORDER, sales_channel_id: "sc_c" }],
    ["JYT's own channel", { ...ORDER, sales_channel_id: "sc_jyt" }],
    ["no channel (production, inventory)", { ...ORDER, sales_channel_id: null }],
    ["cash on delivery", { ...ORDER, metadata: { payment_method: "cod", is_cod: true, cod: true, payment_mode: "cod" } }],
  ])("%s stays on JYT's account, unmarked", async (_n, order) => {
    const { svc, tokens } = setup([A, B])
    const { data } = await book(svc, order)
    expect(tokens()).toEqual(["TOKEN_JYT"])
    expect(data.provider_refs?.[PARTNER_ACCOUNT_REF]).toBeUndefined()
  })
  it("a parcel leaving another maker's address stays on JYT's account", async () => {
    const { svc, tokens } = setup([A], { location: { ...LOCATION, metadata: { [DROPSHIP_POINT_KEY]: "partner_m" } } })
    await book(svc)
    expect(tokens()).toEqual(["TOKEN_JYT"])
  })
  it("an unreadable key refuses; the parcel never moves to JYT's account", async () => {
    const { svc, calls } = setup([{ ...A, api_config: { provider: "delhivery", api_key_encrypted: { bad: 1 } } }])
    await expect(book(svc)).rejects.toThrow("Nothing was booked")
    expect(calls).toEqual([])
  })
  it("a refused key fails the booking; JYT's account is not tried", async () => {
    const { svc, tokens } = setup([A], { fail: (_u, a) => a.includes("TOKEN_A") })
    await expect(book(svc)).rejects.toThrow()
    expect(tokens()).toEqual(["TOKEN_A"])
  })
  it("a switched-off or removed account is not used", async () => {
    for (const over of [{ status: "inactive" }, { metadata: { partner_id: "partner_a", retired_at: "2026-12-01" } }]) {
      const { svc, tokens } = setup([{ ...A, ...over }])
      await book(svc)
      expect(tokens()).toEqual(["TOKEN_JYT"])
    }
  })
})

describe("the pickup point after an address change", () => {
  const moved = (metadata: any) => ({ location: { ...LOCATION, metadata } })
  const pickups = (calls: any[]) => calls.filter((c) => /cmu\/create/.test(c.url)).map((c) => JSON.parse(new URLSearchParams(c.body).get("data")!).pickup_location.name)
  const registered = (calls: any[]) => calls.filter((c) => /clientwarehouse\/create/.test(c.url)).map((c) => JSON.parse(c.body))

  it("their account: the new name, registered with the new address", async () => {
    const { svc, calls, tokens } = setup([A], moved({ pickup_revision: 3, delhivery_warehouse_name: "jyt-recorded-name" }))
    await book(svc)
    expect(pickups(calls)).toEqual(["warehouse-shop0001-3"])
    expect(registered(calls)).toEqual([expect.objectContaining({ name: "warehouse-shop0001-3", pin: "176215" })])
    expect(tokens()).toEqual(["TOKEN_A"])
  })
  it("JYT's account: the recorded name, or the new one registered first", async () => {
    const jyt = { ...ORDER, sales_channel_id: "sc_jyt" }
    const kept = setup([], moved({ delhivery_warehouse_name: "warehouse-recorded" }))
    await book(kept.svc, jyt).catch(() => undefined) // the stub knows no such warehouse; the name sent is the point
    expect([pickups(kept.calls)[0], registered(kept.calls)]).toEqual(["warehouse-recorded", []])
    const fresh = setup([], moved({ pickup_revision: 2 }))
    await book(fresh.svc, jyt)
    expect(pickups(fresh.calls)).toEqual(["warehouse-shop0001-2"])
    expect(registered(fresh.calls)).toHaveLength(1)
    expect(fresh.tokens()).toEqual(["TOKEN_JYT"])
  })
})

describe("cancelling goes to the account that booked", () => {
  const data = (id?: string) => ({ data: { waybill: "123", ...(id ? { provider_refs: { [PARTNER_ACCOUNT_REF]: id } } : {}) } })
  it("theirs, JYT's, also after they removed or switched it", async () => {
    const retired = { ...A, status: "inactive", metadata: { partner_id: "partner_a", retired_at: "2026-12-01" } }
    const own = setup([retired, row("sp_a2", "partner_a", "TOKEN_A2", { metadata: { partner_id: "partner_a", default_at: "2026-12-02" } })])
    await own.svc.cancelFulfillment(data("sp_a"))
    expect(own.tokens()).toEqual(["TOKEN_A"])
    const jyt = setup([A])
    await jyt.svc.cancelFulfillment(data())
    expect(jyt.tokens()).toEqual(["TOKEN_JYT"])
  })
  it("an account that is gone, or JYT's own row named in the mark, refuses", async () => {
    for (const id of ["sp_gone", "sp_jyt"]) {
      const { svc, calls } = setup([JYT, B])
      await expect(svc.cancelFulfillment(data(id))).rejects.toThrow("no longer saved here")
      expect(calls).toEqual([])
    }
  })
})

describe("the price at checkout", () => {
  const ctx: any = { sales_channel_id: "sc_a", from_location: LOCATION, shipping_address: { postal_code: "411001" }, items: [{ quantity: 1, variant: { weight: 400 } }] }
  it("their rate card for their shop, JYT's for others", async () => {
    const own = setup([A])
    expect((await own.svc.calculatePrice({}, {}, ctx)).calculated_amount).toBeGreaterThan(0)
    expect(own.tokens()).toEqual(["TOKEN_A"])
    const other = setup([A])
    await other.svc.calculatePrice({}, {}, { ...ctx, sales_channel_id: "sc_b" })
    expect(other.tokens()).toEqual(["TOKEN_JYT"])
  })
  it("a refused key never means free shipping: JYT's rate card answers", async () => {
    const { svc, tokens, logger } = setup([A], { fail: (_u, a) => a.includes("TOKEN_A") })
    expect((await svc.calculatePrice({}, {}, ctx)).calculated_amount).toBeGreaterThan(0)
    expect(tokens()).toEqual(["TOKEN_A", "TOKEN_JYT"])
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain("TOKEN_A")
  })
})

it("the drop-ship mark is the one the drop-ship code writes", () => {
  expect(DROPSHIP_POINT_KEY).toBe(dropship.DROPSHIP_POINT_KEY)
})

it("JYT records no courier cost for a parcel on their account", async () => {
  const container: any = {
    resolve: () => ({
      graph: async () => ({
        data: [{ id: "ful_1", provider_id: "delhivery_delhivery", data: { waybill: "123", provider_refs: { [PARTNER_ACCOUNT_REF]: "sp_a" } } }],
      }),
    }),
  }
  expect(await recordDelhiveryCostForFulfillment(container, { order_id: "order_1", fulfillment_id: "ful_1" })).toEqual({ recorded: false, reason: "partner's own account" })
})
