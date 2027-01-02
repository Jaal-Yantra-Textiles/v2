import { DtdcClient, isPincodeServiceable } from "@jytextiles/medusa-plugin-dtdc-shipping/lib/dtdc-client"
import { DtdcProviderAdapter } from "@jytextiles/medusa-plugin-dtdc-shipping/providers/dtdc/adapter"

/**
 * DTDC booking, label, tracking and cancellation against a fake DTDC.
 *
 * The plugin's own client and adapter run; only the network is replaced, through
 * the plugin's `fetchImpl` option. The answers have the shapes DTDC's test hosts
 * gave. This used to call those hosts for real and went red whenever they were
 * down. What it cannot tell us is that DTDC has changed its API.
 *
 * All names, keys and numbers are made up.
 */

const BOOKING = "https://alphademodashboardapi.shipsy.io/api/customer/integration/consignment"
const TRACKING = "https://dtdcstagingapi.dtdc.com/dtdc-tracking-api/dtdc-api/rest/JSONCnTrk/getTrackDetails"
const TRACKING_LOGIN = "https://dtdcstagingapi.dtdc.com/dtdc-api/api/dtdc/authenticate"
const PINCODES = "https://smarttrack-ctbsplus.dtdc.com/ratecalapi/PincodeApiCall"

const ACCOUNT = {
  customer_code: "TEST01",
  api_key: "test-api-key",
  tracking_username: "TEST01_trk",
  tracking_password: "test-password",
  sandbox: true,
}

const ORIGIN_PIN = "110046"
const DEST_PIN = "636010"
const UNSERVED_PIN = "999999"

const TO_ADDRESS = {
  name: "TEST CUSTOMER",
  phone: "9000000107",
  address_1: "1/100 example nagar testpuram",
  address_2: "",
  city: "SALEM",
  state: "Tamil Nadu",
  pincode: DEST_PIN,
}

const FROM_ADDRESS = {
  name: "TEST ENTERPRISES",
  phone: "9000000108",
  address_1: "Example Park & Old Sample Road #4",
  address_2: "",
  city: "New Delhi",
  state: "Delhi",
  pincode: ORIGIN_PIN,
}

const PARCEL = {
  reference_id: "order-5001",
  payment_mode: "prepaid" as const,
  pickup_location_name: "TEST ENTERPRISES",
  to: TO_ADDRESS,
  from: FROM_ADDRESS,
  items: [{ name: "Test textile", quantity: 3, unit_price: 500 }],
  weight_grams: 500,
  dimensions_cm: { length: 30, width: 25, height: 5 },
}

type Call = { url: string; method: string; headers: Record<string, string>; body: any }

const json = (body: any, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

/** A DTDC that remembers what it booked. `answer` overrides one call's reply. */
function fakeDtdc() {
  const calls: Call[] = []
  const booked = new Set<string>()
  let answer: ((call: Call) => Response | undefined) | undefined

  const fetchImpl = async (url: string, init: Record<string, any> = {}) => {
    const call: Call = {
      url,
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: init.body ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    const override = answer?.(call)
    if (override) return override

    if (url === PINCODES) {
      const served = call.body.desPincode !== UNSERVED_PIN
      return json({
        ZIPCODE_RESP: [{ SERV_COD: served ? "Y" : "N" }],
        SERV_LIST: [{ b2C_SERVICEABLE: served ? "YES" : "NO" }],
        SERV_LIST_DTLS: served ? [{ NAME: "PRIORITY" }] : [],
        SERV_ORG_BR: [{ CODE: "A47" }],
      })
    }
    if (url.startsWith(`${TRACKING_LOGIN}?`)) return new Response("TEST01_trk:token")
    if (url === TRACKING) {
      if (call.headers["X-Access-Token"] !== "TEST01_trk:token") return json({}, 401)
      const known = booked.has(call.body.strcnno)
      return json({
        trackHeader: known ? { strShipmentNo: call.body.strcnno, strStatus: "Pickup Awaited" } : {},
        trackDetails: known
          ? [{
              strCode: "SPL",
              strAction: "Softdata Upload",
              strOrigin: "GHAZIABAD APEX",
              strActionDate: "27082026",
              strActionTime: "0806",
            }]
          : [],
      })
    }

    if (url.startsWith(BOOKING) && call.headers["api-key"] !== ACCOUNT.api_key) {
      return json({ error: { message: "Invalid api key" } }, 401)
    }
    if (url === `${BOOKING}/softdata`) {
      const consignment = call.body.consignments[0]
      if (consignment.service_type_id === "GROUND_EXPRESS") {
        return json({ status: "OK", data: [{ success: false, message: "NOT APPLICABLE FOR THIS PINCODE PAIR" }] })
      }
      const awb = `X${String(booked.size + 1).padStart(10, "0")}`
      booked.add(awb)
      return json({ status: "OK", data: [{ success: true, reference_number: awb }] })
    }
    if (url.startsWith(`${BOOKING}/shippinglabel/stream?`)) {
      const awb = new URL(url).searchParams.get("reference_number")!
      return booked.has(awb)
        ? new Response("%PDF-1.4 label", { headers: { "content-type": "application/pdf" } })
        : json({ error: { message: "Consignment not found" } }, 404)
    }
    if (url === `${BOOKING}/cancel`) {
      const awb = call.body.AWBNo[0]
      return booked.delete(awb)
        ? json({ status: "OK", success: true, successConsignments: [{ reference_number: awb }] })
        : json({ status: "OK", success: false, failures: [{ message: "REJECTED_BY_ERP_SERVER" }] })
    }
    throw new Error(`The fake DTDC has no answer for ${call.method} ${url}`)
  }

  return {
    calls,
    to: (prefix: string) => calls.filter((c) => c.url.startsWith(prefix)),
    replyWith: (fn: typeof answer) => { answer = fn },
    options: { ...ACCOUNT, fetchImpl },
  }
}

describe("DTDC carrier (fake DTDC)", () => {
  let dtdc: ReturnType<typeof fakeDtdc>
  let adapter: DtdcProviderAdapter

  beforeEach(() => {
    dtdc = fakeDtdc()
    adapter = new DtdcProviderAdapter(dtdc.options)
  })

  describe("pincode check", () => {
    it("says yes for a served lane and lists its services", async () => {
      const res = await new DtdcClient(dtdc.options).checkPincodeServiceability(ORIGIN_PIN, DEST_PIN)
      expect(isPincodeServiceable(res)).toBe(true)
      expect(res.SERV_LIST_DTLS?.map((p: any) => p.NAME)).toContain("PRIORITY")
      expect(dtdc.calls[0].body).toEqual({ orgPincode: ORIGIN_PIN, desPincode: DEST_PIN })
      expect(await adapter.checkServiceability(DEST_PIN)).toBe(true)
    })

    it("says no for an unserved pincode, and when DTDC is down", async () => {
      expect(await adapter.checkServiceability(UNSERVED_PIN)).toBe(false)
      dtdc.replyWith(() => json({}, 502))
      expect(await adapter.checkServiceability(DEST_PIN)).toBe(false)
    })
  })

  describe("booking", () => {
    it("books one box and returns DTDC's number with its tracking link", async () => {
      const result = await adapter.createShipment(PARCEL)
      expect(result).toMatchObject({ carrier: "dtdc", awb: "X0000000001", tracking_number: "X0000000001" })
      expect(result.tracking_url).toContain("X0000000001")

      const [call] = dtdc.to(`${BOOKING}/softdata`)
      expect(call.method).toBe("POST")
      expect(call.body.consignments).toHaveLength(1)
      expect(call.body.consignments[0]).toMatchObject({
        customer_code: "TEST01",
        service_type_id: "PRIORITY",
        customer_reference_number: "order-5001",
        // Grams in, kilos out; three units still travel in one box.
        weight: "0.5",
        weight_unit: "kg",
        num_pieces: "1",
        cod_collection_mode: "",
        cod_amount: "",
        description: "Test textile",
        // DTDC refuses & and # in an address line.
        origin_details: { pincode: ORIGIN_PIN, address_line_1: "Example Park Old Sample Road 4" },
        destination_details: { pincode: DEST_PIN, phone: "9000000107" },
      })
    })

    it("sends the amount to collect on a cash on delivery parcel", async () => {
      await adapter.createShipment({ ...PARCEL, payment_mode: "cod", cod_amount: 1500 })
      expect(dtdc.to(`${BOOKING}/softdata`)[0].body.consignments[0]).toMatchObject({
        cod_collection_mode: "CASH",
        cod_amount: "1500",
      })
    })

    it("books again with the pickup branch when DTDC cannot find one itself", async () => {
      dtdc.replyWith((call) =>
        call.url === `${BOOKING}/softdata` && !call.body.consignments[0].hub_code
          ? json({ data: [{ success: false, reason: "AUTO_ALLOCATED_HUB_NOT_FOUND" }] })
          : undefined
      )
      expect((await adapter.createShipment(PARCEL)).awb).toBe("X0000000001")
      const bookings = dtdc.to(`${BOOKING}/softdata`)
      expect(bookings).toHaveLength(2)
      expect(bookings[1].body.consignments[0]).toMatchObject({
        hub_code: "A47",
        origin_details: { address_hub_code: "A47" },
      })
    })

    it("fails when DTDC refuses the service for the lane", async () => {
      await expect(
        adapter.createShipment({ ...PARCEL, preferred_courier_id: "GROUND_EXPRESS" as any })
      ).rejects.toThrow(/booking failed: NOT APPLICABLE FOR THIS PINCODE PAIR/)
    })

    it("never reports a booking when DTDC answers with an error or nothing", async () => {
      // A 200 whose body carries DTDC's own 502, as its test host sent for days.
      dtdc.replyWith(() => json({ data: [{ success: false, message: "Request to fetch master allocation data failed with status code 502" }] }))
      await expect(adapter.createShipment(PARCEL)).rejects.toThrow(/booking failed: .*502/)
      dtdc.replyWith(() => json({ status: "OK", data: [] }))
      await expect(adapter.createShipment(PARCEL)).rejects.toThrow(/no consignment data/)
      dtdc.replyWith(() => new Response("Bad Gateway", { status: 502 }))
      await expect(adapter.createShipment(PARCEL)).rejects.toThrow(/shipment creation failed \(502\)/)
    })

    it("fails on a wrong key", async () => {
      const wrong = new DtdcProviderAdapter({ ...dtdc.options, api_key: "wrong" })
      await expect(wrong.createShipment(PARCEL)).rejects.toThrow(/failed \(401\)/)
    })
  })

  describe("tracking", () => {
    it("returns the status and scans of a booked parcel", async () => {
      const { awb } = await adapter.createShipment(PARCEL)
      const tracking = await adapter.track({ awb })
      expect(tracking).toMatchObject({ carrier: "dtdc", awb, current_status: "Pickup Awaited" })
      expect(tracking.events).toEqual([
        { timestamp: "27082026 0806", status: "Softdata Upload", location: "GHAZIABAD APEX", scan_type: "created" },
      ])
      expect(dtdc.to(TRACKING)[0].body).toEqual({ trkType: "cnno", strcnno: awb, addtnlDtl: "Y" })
    })

    it("copes with a parcel that has no scans yet", async () => {
      const tracking = await adapter.track({ awb: "X9999999999" })
      expect(tracking).toMatchObject({ awb: "X9999999999", current_status: "Unknown", events: [] })
    })

    it("signs in once, not on every lookup", async () => {
      await adapter.track({ awb: "X1" })
      await adapter.track({ awb: "X2" })
      expect(dtdc.to(TRACKING_LOGIN)).toHaveLength(1)
    })

    it("fails when the tracker is down, rather than showing an empty parcel", async () => {
      dtdc.replyWith((call) => (call.url === TRACKING ? json({}, 502) : undefined))
      await expect(adapter.track({ awb: "X1" })).rejects.toThrow(/tracking failed \(502\)/)
    })
  })

  describe("label", () => {
    it("returns the PDF", async () => {
      const { awb } = await adapter.createShipment(PARCEL)
      const label = await adapter.getLabel({ awb })
      expect(label.format).toBe("pdf")
      expect(Buffer.from(String(label.data), "base64").toString("latin1")).toBe("%PDF-1.4 label")
    })

    it("fails on an error, even one sent as a 200, never returning it as a label", async () => {
      await expect(adapter.getLabel({ awb: "X9" })).rejects.toThrow(/label fetch failed \(404\): Consignment not found/)
      dtdc.replyWith(() => json({ error: { message: "Label not ready" } }))
      await expect(adapter.getLabel({ awb: "X9" })).rejects.toThrow(/not a PDF\): Label not ready/)
    })
  })

  describe("cancellation", () => {
    it("says whether DTDC accepted it", async () => {
      const { awb } = await adapter.createShipment(PARCEL)
      expect((await adapter.cancelShipment({ awb })).success).toBe(true)
      expect(dtdc.to(`${BOOKING}/cancel`)[0].body).toEqual({ AWBNo: [awb], customerCode: "TEST01" })
      // Already gone: DTDC answers 200 with a refusal inside.
      expect((await adapter.cancelShipment({ awb })).success).toBe(false)
    })
  })
})
