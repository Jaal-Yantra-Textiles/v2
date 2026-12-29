import { indiaPostBot, indiaPostBooker } from "../../../lib/courier-booking/booker"
import {
  buildIndiaPostBookingRequest,
  getIndiaPostJob,
  indiaPostAddressProblem,
  parseIndiaPostJob,
  readIndiaPostProxyConfig,
  splitName,
  startIndiaPostBooking,
} from "../lib/india-post-proxy"
import { partnerBookingStage } from "../lib/manual-carriers"

const FROM = {
  name: "Neel Looms Unit",
  phone: "+91 90000 00001",
  address_1: "1 Loom Lane",
  city: "Bhuj",
  state: "Gujarat",
  pincode: "370020",
}
const TO = { ...FROM, name: "Warehouse", phone: "9000000002", address_1: "2 Hill Road", pincode: "176215" }
const box = { length: 40, breadth: 30, height: 10.2 }
const config = { url: "https://bot.test", apiKey: "k" }
const answer = (status: number, body: any) =>
  jest.fn().mockResolvedValue({ status, ok: status < 400, json: async () => body }) as any

describe("India Post bot client", () => {
  it("is off unless both settings are set", () => {
    expect(readIndiaPostProxyConfig({})).toBeNull()
    expect(indiaPostBooker({ INDIA_POST_PROXY_URL: "https://bot.test" })).toBeNull()
    expect(indiaPostBooker({ INDIA_POST_PROXY_API_KEY: "k" })).toBeNull()
    expect(readIndiaPostProxyConfig({ INDIA_POST_PROXY_URL: "https://bot.test/", INDIA_POST_PROXY_API_KEY: "k" })).toEqual(config)
  })

  it("asks for the contract parcel, always to be collected, and never more than allowed", () => {
    const asked = buildIndiaPostBookingRequest({ from: FROM, to: TO, weightGrams: 1200.4, box, pickupDate: "2027-03-05", maxTotal: 640 })
    expect(asked.sender).toMatchObject({ firstName: "Neel", lastName: "Looms Unit", mobile: "9000000001", pincode: 370020 })
    expect(asked.recipient).toMatchObject({ firstName: "Warehouse", lastName: "Warehouse", pincode: 176215 })
    // Rounded up: a lighter or smaller parcel than the real one is charged as a wrong one.
    expect(asked.articles).toEqual([{ weightGrams: 1201, length: 40, breadth: 30, height: 11, shape: "Box Type" }])
    expect(asked.handover).toEqual({ mode: "Doorstep Pickup", pincode: 370020, pickupDate: "2027-03-05" })
    expect(asked.maxTotal).toBe(640)
  })

  it("names what an address is missing", () => {
    expect(indiaPostAddressProblem({ ...FROM, phone: "123", pincode: "37002" }, "Ship-from")).toBe(
      "Ship-from address is missing 10-digit mobile, 6-digit pincode"
    )
    expect(indiaPostAddressProblem(FROM, "Ship-from")).toBeNull()
    expect(splitName("")).toEqual({ firstName: "Warehouse", lastName: "Warehouse" })
  })

  it("reads a finished job, and never its screenshot", () => {
    const b = parseIndiaPostJob({
      id: "job_1",
      status: "done",
      result: {
        article: { total: 312.5, barcode: "XX000000001IN", chargedWeight: 1200 },
        total: 322.5,
        refs: [{ bookingRef: "900000000001", articleNumber: "XX000000001IN" }],
        paid: null,
        after: "data:image/png;base64,SCREENSHOT",
      },
    })
    expect(b).toEqual({ articleNumber: "XX000000001IN", bookingRef: "900000000001", total: 322.5, chargedWeight: "1200" })
  })

  it.each([
    ["stopped before the cart", { status: "failed", error: "costs 1,400", activities: [{ activity: "login", status: "ok" }] }, "not_booked"],
    ["failed after the cart", { status: "failed", activities: [{ activity: "addToCart", status: "ok" }] }, "unclear"],
    ["only saw the cart button pressed", { status: "failed", activities: [{ activity: "addToCart", status: "running" }] }, "unclear"],
    ["finished without a number", { status: "done", result: { refs: [] } }, "unclear"],
  ])("a job that %s reads as %s", async (_, job, state) => {
    expect((await indiaPostBot(config, { fetchImpl: answer(200, { id: "j", ...job }) }).check("j")).state).toBe(state)
  })

  it("a lost job is unclear; one still running is not an answer", async () => {
    expect((await indiaPostBot(config, { fetchImpl: answer(404, {}) }).check("j")).state).toBe("unclear")
    expect(await getIndiaPostJob(config, "j", { fetchImpl: answer(404, {}) })).toBeNull()
    for (const status of ["queued", "running"]) {
      expect(await indiaPostBot(config, { fetchImpl: answer(200, { status }) }).check("j")).toEqual({ state: "working" })
    }
    await expect(indiaPostBot(config, { fetchImpl: answer(502, {}) }).check("j")).rejects.toThrow(/502/)
  })

  it("queues with the key and reads the job id", async () => {
    const f = answer(202, { jobId: "job_1", runId: "run_1" })
    expect(await startIndiaPostBooking(config, {} as any, { fetchImpl: f })).toEqual({ jobId: "job_1", runId: "run_1" })
    expect(f.mock.calls[0][0]).toBe("https://bot.test/bookings")
    expect(f.mock.calls[0][1].headers["x-api-key"]).toBe("k")
  })

  it("asking ends as not booked only when that is certain", async () => {
    const request = {
      ...{ from: FROM, to: TO, weightGrams: 1, box, pickupDate: "2027-03-05", maxTotalPaise: 1000 },
      ...{ reference: "cbk_1", takeNumber: jest.fn() },
    }
    const start = async (fetchImpl: any) => (await indiaPostBot(config, { fetchImpl }).start(request)).state
    expect(await start(answer(401, {}))).toBe("not_booked")
    expect(await start(answer(422, { error: "maxTotal is required" }))).toBe("not_booked")
    expect(await start(answer(500, {}))).toBe("unclear")
    expect(await start(answer(202, {}))).toBe("unclear")
    expect(await start(jest.fn().mockRejectedValue(Object.assign(new Error("t"), { name: "TimeoutError" })))).toBe("unclear")
  })
})

describe("partnerBookingStage", () => {
  const pending = (auto?: string) => ({ status: "booking_pending", metadata: auto ? { auto_booking: { status: auto } } : {} })
  it("a parcel in JYT's hands is waiting, whatever the bot did; otherwise the team books it", () => {
    expect(partnerBookingStage(pending() as any, true)).toBe("waiting_confirm")
    expect(partnerBookingStage(pending("booked") as any, false)).toBe("waiting_confirm")
    expect(partnerBookingStage(pending("running") as any, false)).toBe("waiting_confirm")
    expect(partnerBookingStage(pending() as any, false)).toBe("requested")
    expect(partnerBookingStage({ status: "created" } as any, true)).toBeNull()
  })
})
