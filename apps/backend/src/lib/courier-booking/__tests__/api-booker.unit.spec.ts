import { forgetIndiaPostQuotes } from "../../india-post/quote"
import { readIndiaPostSettings } from "../../india-post/settings"
import { indiaPostApi } from "../api-booker"
import { indiaPostBooker, indiaPostBookerById } from "../booker"

const env = {
  INDIA_POST_API_URL: "https://relay.test",
  INDIA_POST_API_KEY: "k3y",
  INDIA_POST_API_BOOKING: "1",
  INDIA_POST_CUSTOMER_ID: "1000000001",
  INDIA_POST_CONTRACTS: "SP_INLAND_PARCEL=11111111",
  INDIA_POST_NUMBER_RANGE: "ZZ00000001XIN-ZZ00000100XIN",
}
const place = (name: string, pincode: string) => ({
  name,
  phone: "+91 90000 00001",
  address_1: "1 Test Road",
  city: "Testpur",
  state: "Himachal Pradesh",
  pincode,
  country: "IN",
})
const NUMBER = "ZZ000000014IN"
const http = (status: number, body: unknown) => ({
  ok: status < 400,
  status,
  headers: { get: () => "application/json" },
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
  arrayBuffer: async () => new ArrayBuffer(0),
})

async function book(answer: unknown, over: Record<string, any> = {}, settingsOver = {}) {
  forgetIndiaPostQuotes()
  const sent: any[] = []
  const takeNumber = jest.fn(async () => NUMBER)
  const fetchImpl = jest.fn(async (url: string, init?: any) => {
    if (url.includes("pincode-search")) {
      return http(200, { success: true, data: [{ office_id: "10000002", office_type_code: "SPO", delivery_office_flag: true }] })
    }
    if (url.includes("tariff")) return http(200, { success: true, product_code: over.code ?? "SP_INLAND_PARCEL", final_amount: 178 })
    sent.push({ url, body: JSON.parse(init.body) })
    if (answer instanceof Error) throw answer
    return answer
  })
  const settings = readIndiaPostSettings({ ...env, ...settingsOver })!
  const result = await indiaPostApi(settings, { fetchImpl: fetchImpl as any }).start({
    from: place("Test Maker", "176215"),
    to: place("Test Buyer", "110001"),
    weightGrams: 1000,
    box: { length: 30, breadth: 20, height: 10 },
    pickupDate: "2027-03-05",
    maxTotalPaise: 20000,
    reference: "cbk_1",
    takeNumber,
    ...over,
  })
  return { result, sent, takeNumber }
}
const valid = (barcode_no = NUMBER, calculated_tariff: number | null = 178) => ({ barcode_no, calculated_tariff })

describe("booking through India Post's API", () => {
  it("books one parcel, collected at the door, on the contract of its article type", async () => {
    const { result, sent } = await book(http(200, { success: true, valid_articles: [valid()], error_articles: [] }))
    expect(result).toEqual({ state: "booked", articleNumber: NUMBER, pricePaise: 17800, note: null })
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe("https://relay.test/api/process-articles/1000000001")
    expect(sent[0].body.articles).toEqual([
      expect.objectContaining({
        contract_id: "11111111",
        barcode_no: NUMBER,
        article_type: "SP_INLAND_PARCEL",
        pickup_or_dropoff: "PICKUP",
        pickup_address_flag: "TRUE",
        pickup_dropoff_office_id: 10000002,
        pickup_schedule_slot: "10:00-13:00",
        pickup_schedule_date: "03/05/2027 10:00:00 AM",
        length: "30",
        breadth_diameter: "20",
        height: "10",
        bulk_reference: "cbk_1",
        pickup_mobile_no: "9000000001",
      }),
    ])
  })

  it("says 'not booked' only when that is certain", async () => {
    const state = async (answer: unknown) => (await book(answer)).result.state
    const bad = (barcode_no: string) => ({ barcode_no, errors: ["Not served"] })
    expect(await state(http(200, { success: true, valid_articles: [], error_articles: [bad(NUMBER)] }))).toBe("not_booked")
    expect(await state(http(503, { relay: true, sent: false, message: "no sign-in" }))).toBe("not_booked")
    expect(await state(http(403, { message: "You are not authorized to access this API" }))).toBe("not_booked")
    expect(await state(http(400, { success: false, message: "Request validation failed" }))).toBe("not_booked")

    expect(await state(http(504, { relay: true, sent: true, message: "no full answer" }))).toBe("unclear")
    expect(await state(http(500, {}))).toBe("unclear")
    expect(await state(http(429, {}))).toBe("unclear")
    expect(await state(new Error("socket hang up"))).toBe("unclear")
    // The relay's own refusal, but after it had asked.
    expect(await state(http(400, { relay: true, sent: true, message: "?" }))).toBe("unclear")
    expect(await state(http(200, "<html>"))).toBe("unclear")
    expect(await state(http(200, { success: true, valid_articles: [], error_articles: [] }))).toBe("unclear")
    expect(await state(http(200, { success: true, valid_articles: [valid("ZZ000000028IN")], error_articles: [] }))).toBe("unclear")
    // Both accepted and refused.
    expect(await state(http(200, { success: true, valid_articles: [valid()], error_articles: [bad(NUMBER)] }))).toBe("unclear")
    // The top-level flag is not the answer, either way.
    expect(await state(http(200, { success: false, valid_articles: [valid()], error_articles: [] }))).toBe("booked")
  })

  it("asks nothing and uses no number when the parcel can't go", async () => {
    for (const over of [
      { maxTotalPaise: 17700 },
      { box: { length: 10, breadth: 20, height: 10 } },
      { from: { ...place("Test Maker", "176215"), phone: "12345" } },
      { code: "SP_INLAND_DOC" }, // priced as a document, and JYT has no contract for those here
    ]) {
      const { result, sent, takeNumber } = await book(http(200, {}), over)
      expect(result.state).toBe("not_booked")
      expect(sent).toHaveLength(0)
      expect(takeNumber).not.toHaveBeenCalled()
    }
    const { result, sent } = await book(http(200, {}), { takeNumber: async () => Promise.reject(new Error("used up")) })
    expect(result).toEqual({ state: "not_booked", error: "used up" })
    expect(sent).toHaveLength(0)
  })

  it("points out a higher charge, and never raises the partner's price by itself", async () => {
    const { result } = await book(http(200, { success: true, valid_articles: [valid(NUMBER, 236)], error_articles: [] }))
    expect(result).toMatchObject({ state: "booked", pricePaise: 17800, note: expect.stringContaining("₹236") })
  })
})

describe("which booker", () => {
  const bot = { INDIA_POST_PROXY_URL: "https://bot.test", INDIA_POST_PROXY_API_KEY: "k" }
  it("is the bot unless API booking is switched on in full", () => {
    expect(indiaPostBooker({})).toBeNull()
    expect(indiaPostBooker(bot)!.id).toBe("bot")
    expect(indiaPostBooker({ ...bot, ...env, INDIA_POST_API_BOOKING: "0" })!.id).toBe("bot")
    expect(indiaPostBooker({ ...bot, ...env, INDIA_POST_NUMBER_RANGE: "" })!.id).toBe("bot")
    expect(indiaPostBooker({ ...bot, ...env })).toMatchObject({ id: "api", needsApproval: true })
  })
  it("a booking stays with the booker it was asked of", () => {
    expect(indiaPostBookerById("bot", { ...bot, ...env })!.id).toBe("bot")
    expect(indiaPostBookerById("api", bot)).toBeNull()
  })
})
