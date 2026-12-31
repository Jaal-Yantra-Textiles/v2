import { forgetIndiaPostQuotes, quoteIndiaPost } from "../quote"
import { readIndiaPostSettings } from "../settings"

const env = { INDIA_POST_API_URL: "https://relay.test/", INDIA_POST_API_KEY: "k3y" }
const PARCEL = {
  use: "b2b" as "b2b" | "store",
  fromPincode: "176215",
  toPincode: "110001",
  weightGrams: 1000,
  box: { length: 30, breadth: 20, height: 10 },
}
const answer = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  headers: { get: () => "application/json" },
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  arrayBuffer: async () => new ArrayBuffer(0),
})
const OFFICE = { office_id: "10000002", office_type_code: "SPO", delivery_office_flag: true }
const PRICE = { success: true, product_code: "SP_INLAND_PARCEL", final_amount: 178, chargeable_weight: 1200 }

const relay = (over: { offices?: any; price?: any } = {}) =>
  jest.fn(async (url: string, _init?: any) => {
    const a = url.includes("pincode-search")
      ? over.offices ?? answer(200, { success: true, data: [OFFICE] })
      : over.price ?? answer(200, PRICE)
    if (a instanceof Error) throw a
    return a
  })
const quote = (fetchImpl: any, parcel = PARCEL, extra: Record<string, string> = {}, now?: () => number) =>
  quoteIndiaPost(parcel, { settings: readIndiaPostSettings({ ...env, ...extra }), fetchImpl, now })

describe("India Post live price", () => {
  beforeEach(forgetIndiaPostQuotes)

  it("asks our relay with its key, never a sign-in, and remembers the answer briefly", async () => {
    const f = relay()
    let at = 0
    expect(await quote(f, PARCEL, {}, () => at)).toEqual({
      state: "priced",
      pricePaise: 17800,
      articleType: "SP_INLAND_PARCEL",
      chargedGrams: 1200,
      officeId: "10000002",
    })
    expect(f).toHaveBeenCalledTimes(2)
    const price = f.mock.calls.find(([url]) => url.includes("tariff"))!
    expect(price[0]).toMatch(/^https:\/\/relay\.test\/api\/v1\/speed-post\/tariffs\?product-code=SP&weight=1000/)
    expect(price[1].headers).toEqual({ Accept: expect.any(String), "x-api-key": "k3y" })
    await quote(f, PARCEL, {}, () => at)
    expect(f).toHaveBeenCalledTimes(2)
    at = 11 * 60_000
    await quote(f, PARCEL, {}, () => at)
    expect(f).toHaveBeenCalledTimes(3)
  })

  it("rounds a parcel up, so it is never priced smaller than it is", async () => {
    const f = relay()
    await quote(f, { ...PARCEL, weightGrams: 1000.2, box: { length: 30.1, breadth: 20, height: 10.9 } })
    expect(f.mock.calls.find(([url]) => url.includes("tariff"))![0]).toMatch(/weight=1001.*length=31&width=20&height=11/)
  })

  it("keeps 'can't take it' and 'could not ask' apart", async () => {
    const state = async (f: any, parcel = PARCEL) => {
      forgetIndiaPostQuotes()
      return (await quote(f, parcel)).state
    }
    const bpoOnly = answer(200, { success: true, data: [{ ...OFFICE, office_type_code: "BPO" }] })
    expect(await state(relay({ offices: bpoOnly }))).toBe("not_offered")
    expect(await state(relay({ price: answer(422, { success: false, error: "no service" }) }))).toBe("not_offered")
    expect(await state(relay(), { ...PARCEL, box: { length: 13, breadth: 20, height: 10 } })).toBe("not_offered")
    expect(await state(relay(), { ...PARCEL, weightGrams: 35001 })).toBe("not_offered")
    expect(await state(relay(), { ...PARCEL, toPincode: "SW1A 1AA" })).toBe("not_offered")

    expect(await state(relay({ price: new Error("timed out") }))).toBe("unknown")
    expect(await state(relay({ price: answer(502, "<html>") }))).toBe("unknown")
    expect(await state(relay({ price: answer(200, "<html>") }))).toBe("unknown")
    expect(await state(relay({ price: answer(503, { relay: true, sent: false, message: "x" }) }))).toBe("unknown")
    expect(await state(relay({ price: answer(400, { relay: true, sent: false, message: "x" }) }))).toBe("unknown")
    expect(await state(relay({ price: answer(200, { ...PRICE, final_amount: 0 }) }))).toBe("unknown")
    expect((await quoteIndiaPost(PARCEL, { settings: null })).state).toBe("unknown")
  })

  it("does not make the next buyer wait for a relay that is down, and tries again soon", async () => {
    const f = relay({ price: new Error("timed out") })
    let at = 0
    await quote(f, PARCEL, {}, () => at)
    const calls = f.mock.calls.length
    expect((await quote(f, PARCEL, {}, () => at + 5_000)).state).toBe("unknown")
    expect(f).toHaveBeenCalledTimes(calls)
    at = 31_000
    await quote(f, PARCEL, {}, () => at)
    expect(f.mock.calls.length).toBeGreaterThan(calls)
  })

  it("adds the pickup charge only as it is set", async () => {
    const price = async (extra: Record<string, string>, final_amount = 178) => {
      forgetIndiaPostQuotes()
      const q = await quote(relay({ price: answer(200, { ...PRICE, final_amount }) }), PARCEL, extra)
      return q.state === "priced" ? q.pricePaise : q
    }
    const charge = { INDIA_POST_PICKUP_CHARGE: "10", INDIA_POST_PICKUP_FREE_FROM: "500" }
    expect(await price({})).toBe(17800)
    expect(await price(charge)).toBe(18800)
    expect(await price(charge, 500)).toBe(50000)
  })
})

describe("whose price", () => {
  beforeEach(forgetIndiaPostQuotes)
  const state = async (use: "b2b" | "store", extra: Record<string, string>) => {
    const f = relay()
    const { state } = await quote(f, { ...PARCEL, use }, extra)
    return [state, f.mock.calls.length > 0]
  }
  it("a shopper gets a price only when it is known to be the public one", async () => {
    expect(await state("store", {})).toEqual(["unknown", false])
    expect(await state("store", { INDIA_POST_TARIFF_SOURCE: "contract" })).toEqual(["unknown", false])
    // Not even by setting: the contract price is never a shopper's.
    const wrong = { INDIA_POST_TARIFF_SOURCE: "contract", INDIA_POST_STORE_PRICE: "contract" }
    expect(await state("store", wrong)).toEqual(["unknown", false])
    expect(await state("store", { INDIA_POST_TARIFF_SOURCE: "public" })).toEqual(["priced", true])
  })
  it("B2B takes either, unless it is set to public only", async () => {
    expect(await state("b2b", {})).toEqual(["priced", true])
    forgetIndiaPostQuotes()
    expect(await state("b2b", { INDIA_POST_B2B_PRICE: "public" })).toEqual(["unknown", false])
    expect(await state("b2b", { INDIA_POST_B2B_PRICE: "public", INDIA_POST_TARIFF_SOURCE: "public" })).toEqual(["priced", true])
  })
})

describe("settings", () => {
  const booking = {
    ...env,
    INDIA_POST_API_BOOKING: "1",
    INDIA_POST_CUSTOMER_ID: "1000000001",
    INDIA_POST_CONTRACTS: "SP_INLAND_PARCEL=11111111",
    INDIA_POST_NUMBER_RANGE: "ZZ00000001XIN-ZZ00000100XIN",
  }
  it("books by API only when every part is there", () => {
    expect(readIndiaPostSettings({})).toBeNull()
    expect(readIndiaPostSettings(env)).toMatchObject({ product: "SP", booking: null })
    expect(readIndiaPostSettings(booking)!.booking).toMatchObject({ range: { prefix: "ZZ", first: 1, last: 100 } })
    for (const key of Object.keys(booking).filter((k) => !(k in env))) {
      expect(readIndiaPostSettings({ ...booking, [key]: "" })!.booking).toBeNull()
    }
    expect(readIndiaPostSettings({ ...booking, INDIA_POST_NUMBER_RANGE: "ZZ1-ZZ2" })!.booking).toBeNull()
  })
  it("offers Business Parcel only on a contract of its own", () => {
    expect(readIndiaPostSettings({ ...booking, INDIA_POST_PRODUCT: "BP" })!.product).toBe("SP")
    const contracts = "SP_INLAND_PARCEL=11111111, BUSINESS_PARCEL=22222222"
    expect(readIndiaPostSettings({ ...booking, INDIA_POST_PRODUCT: "BP", INDIA_POST_CONTRACTS: contracts })!.product).toBe("BP")
    // The bot can only book Speed Post.
    expect(readIndiaPostSettings({ ...booking, INDIA_POST_PRODUCT: "BP", INDIA_POST_CONTRACTS: contracts, INDIA_POST_API_BOOKING: "" })!.product).toBe("SP")
  })
})
