import {
  clearDelhiveryB2bTokenCache,
  DEFAULT_MANIFEST_POLL_DELAYS_MS,
  DEFAULT_NEW_WAREHOUSE_RETRY_DELAYS_MS,
  delhiveryB2bCountry,
  retryWithDelays,
  DELHIVERY_B2B_WALLET_MESSAGE,
  DelhiveryB2bApiError,
  DelhiveryB2bClient,
  DelhiveryB2bPendingBookingError,
  isLrnum,
  isUnknownWarehouseReason,
  jwtExpiryMs,
  manifestJobFailed,
  plainDelhiveryB2bReason,
  pyLiteral,
} from "../client"
import {
  clearDelhiveryB2bPickupMemo,
  DelhiveryB2bProviderAdapter,
  delhiveryB2bBookingOptions,
  normalizeGstNumber,
  normalizePan,
  pickupDay,
  delhiveryB2bWarehouseName,
  firstUrl,
  normalizeDelhiveryB2bTracking,
} from "../adapter"
import {
  createDelhiveryB2bStubFetch,
  delhiveryB2bStubState as stub,
  parsePyLiteral,
  resetDelhiveryB2bStub,
  STUB_TAX_ID_REASON,
  STUB_WALLET_REASON,
} from "../stub-fetch"

/** All values here are made up; nothing in this file reaches Delhivery. */
const creds = { username: "tester", password: "not-a-real-password" }

const client = (over: Record<string, any> = {}) =>
  new DelhiveryB2bClient({
    ...creds,
    fetchImpl: createDelhiveryB2bStubFetch(over.now),
    sleep: async () => undefined,
    ...over,
  })

const adapter = (over: Record<string, any> = {}) =>
  new DelhiveryB2bProviderAdapter({
    ...creds,
    fetchImpl: createDelhiveryB2bStubFetch(),
    sleep: async () => undefined,
    ...over,
  })

const shipment = (over: Record<string, any> = {}) =>
  ({
    reference_id: "INV-TEST-1",
    payment_mode: "prepaid",
    pickup_location_name: "Test Warehouse",
    from: {
      name: "Test Warehouse",
      phone: "9000000000",
      address_1: "1 Test Road",
      city: "Testpur",
      state: "Himachal Pradesh",
      pincode: "176215",
    },
    to: {
      name: "Test Buyer",
      phone: "9111111111",
      address_1: "2 Sample Street",
      city: "Delhi",
      state: "Delhi",
      pincode: "110001",
    },
    items: [{ name: "Cotton fabric", quantity: 40, unit_price: 250 }],
    weight_grams: 15000,
    dimensions_cm: { length: 60, width: 40, height: 40 },
    ...over,
  }) as any

beforeEach(() => {
  resetDelhiveryB2bStub()
  clearDelhiveryB2bTokenCache()
  clearDelhiveryB2bPickupMemo()
})

/** Made-up tax ids in the right shape (the textbook examples). */
const TEST_GST = "22AAAAA0000A1Z5"
const TEST_PAN = "AAAAA0000A"

describe("DelhiveryB2bClient — login and token cache", () => {
  it("logs in once and reuses the token across calls and client instances", async () => {
    await client().pincodeService("110001")
    await client().pincodeService("400001")
    await client().transitDays("110001", "400001")
    expect(stub.logins).toBe(1)
  })

  it("logs in again once the token is close to expiry", async () => {
    let now = Date.UTC(2026, 0, 1)
    const c = client({ now: () => now })
    await c.pincodeService("110001")
    now += 23 * 60 * 60 * 1000 // 23 h: still good
    await c.pincodeService("110001")
    expect(stub.logins).toBe(1)
    now += 58 * 60 * 1000 // 23 h 58 m: inside the 5-minute margin
    await c.pincodeService("110001")
    expect(stub.logins).toBe(2)
  })

  it("logs in again and retries once when a cached token is refused", async () => {
    const c = client()
    await c.pincodeService("110001")
    stub.expireTokenOnce = true
    const data = await c.pincodeService("110001")
    expect(data.pincode_serviceability_data).toHaveLength(1)
    expect(stub.logins).toBe(2)
  })

  it("fails cleanly on a refused login, without leaking the password", async () => {
    const c = new DelhiveryB2bClient({
      username: "",
      password: "not-a-real-password",
      fetchImpl: createDelhiveryB2bStubFetch(),
    })
    const attempt = c.pincodeService("110001")
    await expect(attempt).rejects.toThrow(DelhiveryB2bApiError)
    await expect(attempt).rejects.toThrow("Delhivery B2B login failed: Invalid credentials")
    await attempt.catch((e) => expect(String(e.message)).not.toContain("not-a-real-password"))
  })

  it("reads a JWT's expiry, and shrugs at garbage", () => {
    const part = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url")
    expect(jwtExpiryMs(`${part({})}.${part({ exp: 2000 })}.sig`)).toBe(2000000)
    expect(jwtExpiryMs("not-a-jwt")).toBeNull()
  })
})

describe("DelhiveryB2bClient — reads", () => {
  it("surfaces Delhivery's own words on a bad pin", async () => {
    await expect(client().pincodeService("000000")).rejects.toThrow("000000 is not valid pin")
  })

  it("sends the estimate body the live API accepted", async () => {
    const data = await client().freightEstimate({
      source_pin: "176215",
      consignee_pin: "110001",
      weight_g: 15000,
      dimensions: [{ length_cm: 60, width_cm: 40, height_cm: 40, box_count: 1 }],
      payment_mode: "prepaid",
      inv_amount: 1000,
      freight_mode: "fod",
    })
    expect(stub.lastEstimateBody).toEqual({
      dimensions: [{ length_cm: 60, width_cm: 40, height_cm: 40, box_count: 1 }],
      weight_g: 15000,
      source_pin: "176215",
      consignee_pin: "110001",
      payment_mode: "prepaid",
      inv_amount: 1000,
      freight_mode: "fod",
      rov_insurance: false,
    })
    expect(data.total).toBe(140)
    expect(data.min_charged_wt).toBe(20)
  })

  it("refuses to track something that is not an LR number, before any call", async () => {
    await expect(client().track("12345678901234")).rejects.toThrow("9 digits")
    expect(stub.logins).toBe(0)
    expect(isLrnum("900000001")).toBe(true)
    expect(isLrnum("012345678")).toBe(false)
  })
})

describe("DelhiveryB2bProviderAdapter — quote", () => {
  it("returns one rate row in the shared shape", async () => {
    const rates = await adapter().getRates({
      origin_pincode: "176215",
      destination_pincode: "110001",
      weight_grams: 25000,
      dimensions_cm: { length: 60, width: 40, height: 40 },
    })
    expect(rates).toEqual([
      {
        courier_id: "delhivery_b2b",
        courier_name: "Delhivery B2B",
        amount: 175,
        currency_code: "inr",
        estimated_days: 4,
        is_recommended: true,
      },
    ])
  })

  it("passes the account's refusal through (freight mode)", async () => {
    await expect(
      adapter({ freight_mode: "fop" }).getRates({
        origin_pincode: "176215",
        destination_pincode: "110001",
        weight_grams: 25000,
      })
    ).rejects.toThrow("FoP not allowed for B2B")
  })
})

describe("DelhiveryB2bProviderAdapter — booking (stub only)", () => {
  it("registers the ship-from as a warehouse, books by its name, and returns the LR as the AWB", async () => {
    const result = await adapter().createShipment(shipment())
    expect(result.awb).toBe("900000001")
    expect(result.tracking_number).toBe("900000001")
    expect(result.carrier).toBe("delhivery")
    expect(result.provider_refs).toMatchObject({
      lrnum: "900000001",
      job_id: "stub-job-1",
      master_waybill: "M900000001",
      doc_waybill: "D900000001",
      waybills: ["W900000001"],
      b2b_warehouse_name: "Test Warehouse Testpur",
      courier_rate: 140,
    })
    // The warehouse is on the B2B account's own list, under `<business> <city>`.
    expect(stub.registeredWarehouses.has("Test Warehouse Testpur")).toBe(true)
    expect(stub.lastWarehouseBody).toEqual({
      name: "Test Warehouse Testpur",
      pin_code: "176215",
      city: "Testpur",
      state: "Himachal Pradesh",
      country: "India",
      address_details: {
        address: "1 Test Road",
        contact_person: "Test Warehouse Testpur",
        phone_number: "9000000000",
      },
      // Both were demanded by the live API.
      same_as_fwd_add: true,
      ret_address: {
        address: "1 Test Road",
        pin: "176215",
        city: "Testpur",
        state: "Himachal Pradesh",
        country: "India",
      },
    })
    expect(stub.lastManifest).toMatchObject({
      pickup_location_name: "Test Warehouse Testpur",
      payment_mode: "prepaid",
      weight: "15000",
      rov_insurance: "false",
      dropoff_location: { consignee_name: "Test Buyer", zip: "110001", city: "Delhi" },
      invoices: [{ inv_num: "INV-TEST-1", inv_amt: 10000 }],
      dimensions: [{ box_count: 1, length: 60, width: 40, height: 40 }],
    })
    expect(stub.lastManifest!.shipment_details[0]).toMatchObject({
      order_id: "INV-TEST-1",
      box_count: 1,
      description: "Cotton fabric x 40",
      master: false,
    })
    // By default: freight off our wallet, no billing address, and never the
    // inline ship-from (the live job fails on it).
    expect(stub.lastManifest).not.toHaveProperty("freight_mode")
    expect(stub.lastManifest).not.toHaveProperty("billing_address")
    expect(stub.lastManifest).not.toHaveProperty("pickup_location_detail")
    expect(stub.lastManifest).not.toHaveProperty("cod_amount")
  })

  it("registers a partner's place under the partner's name", async () => {
    const result = await adapter().createShipment(shipment({ shipper_name: "Made-Up Weavers" }))
    expect(stub.lastWarehouseBody.name).toBe("Made-Up Weavers Testpur")
    expect(stub.lastManifest!.pickup_location_name).toBe("Made-Up Weavers Testpur")
    expect(result.provider_refs!.b2b_warehouse_name).toBe("Made-Up Weavers Testpur")
  })

  it("#3027 registers with the country as a name: IN (what our addresses carry) becomes India", async () => {
    const from = { ...shipment().from, country: "IN" }
    const result = await adapter().createShipment(shipment({ from }))
    expect(stub.lastWarehouseBody.country).toBe("India")
    expect(stub.lastWarehouseBody.ret_address.country).toBe("India")
    expect(result.awb).toBe("900000001")
  })

  it("#3027 reads the country as a pure function", () => {
    for (const v of ["IN", "in", " In ", "IND", "india", "INDIA", "India", "", null, undefined]) {
      expect(delhiveryB2bCountry(v as any)).toBe("India")
    }
    // Not ours to rewrite: Delhivery refuses it in its own words.
    expect(delhiveryB2bCountry("NP")).toBe("NP")
    expect(delhiveryB2bCountry("Indiana")).toBe("Indiana")
  })

  describe("#3027 a ship-from registered a moment ago is not bookable for about a minute", () => {
    const RETRY = [11, 22, 33]
    const timed = (over: Record<string, any> = {}) => {
      const sleeps: number[] = []
      const a = adapter({
        newWarehouseRetryDelaysMs: RETRY,
        sleep: async (ms: number) => {
          sleeps.push(ms)
        },
        ...over,
      })
      return { a, sleeps, waits: () => sleeps.filter((ms) => RETRY.includes(ms)) }
    }

    it("waits and books again, once, when the first tries are refused", async () => {
      stub.newWarehouseRefusals = 2
      const { a, waits } = timed()
      const result = await a.createShipment(shipment())
      expect(result.awb).toBe("900000001")
      expect(waits()).toEqual([11, 22])
      expect(stub.warehouseCalls).toBe(1) // registered once, not per try
      expect(stub.manifestPosts).toBe(1) // one booking
    })

    it("does not wait at all when the first booking goes through", async () => {
      const { a, waits } = timed()
      await a.createShipment(shipment())
      expect(waits()).toEqual([])
    })

    it("gives up after the last gap with a clear message, and books nothing", async () => {
      stub.newWarehouseRefusals = 99
      const sleeps: number[] = []
      const attempt = adapter({ sleep: async (ms: number) => void sleeps.push(ms) }).createShipment(shipment())
      await expect(attempt).rejects.toThrow(
        'The ship-from "Test Warehouse Testpur" was registered on the Delhivery B2B account just now, and Delhivery still does not book from it after 4 tries over 60 seconds. Nothing was booked.'
      )
      await expect(attempt).rejects.toThrow("book again shortly. It does not need registering again.")
      // The default gaps, in order, and no more than them.
      expect(sleeps).toEqual([15000, 20000, 25000])
      expect(stub.manifestPosts).toBe(0)
    })

    it("the default gaps are three more tries over one minute", () => {
      expect(DEFAULT_NEW_WAREHOUSE_RETRY_DELAYS_MS).toEqual([15000, 20000, 25000])
      expect(DEFAULT_NEW_WAREHOUSE_RETRY_DELAYS_MS.reduce((s, d) => s + d, 0)).toBe(60000)
    })

    it("does not retry a warehouse it did not just register", async () => {
      const { a, sleeps } = timed()
      await expect(a.createShipment(shipment({ b2b_pickup_location_name: "Nobody Knows" }))).rejects.toThrow(
        'does not have the ship-from "Nobody Knows"'
      )
      expect(sleeps).toEqual([])
    })

    it("does not retry any other failure: an empty wallet is booked once and reported", async () => {
      stub.walletEmpty = "data"
      const { a, waits } = timed()
      await expect(a.createShipment(shipment())).rejects.toThrow(DELHIVERY_B2B_WALLET_MESSAGE)
      expect(waits()).toEqual([])
      expect(stub.manifestPosts).toBe(1)
    })

    it("never sends a booking twice when the job is only slow (it may still exist)", async () => {
      stub.pendingPolls = 99
      const { a, waits } = timed({ manifestPollDelaysMs: [1, 1] })
      await expect(a.createShipment(shipment())).rejects.toThrow(DelhiveryB2bPendingBookingError)
      expect(waits()).toEqual([])
      expect(stub.manifestPosts).toBe(1)
    })

    it("retryWithDelays: pure timing, no clock of its own", async () => {
      const slept: number[] = []
      const sleep = async (ms: number) => void slept.push(ms)
      let calls = 0
      const flaky = async () => {
        calls++
        if (calls < 3) throw new Error("not yet")
        return "done"
      }
      await expect(
        retryWithDelays(flaky, { delaysMs: [5, 6, 7], sleep, retryable: (e) => e.message === "not yet" })
      ).resolves.toEqual({ result: "done", attempts: 3, waited_ms: 11 })
      expect(slept).toEqual([5, 6])

      // Not retryable: thrown at once, nothing slept.
      slept.length = 0
      calls = 0
      await expect(retryWithDelays(flaky, { delaysMs: [5, 6, 7], sleep, retryable: () => false })).rejects.toThrow("not yet")
      expect(calls).toBe(1)
      expect(slept).toEqual([])

      // Gaps run out: the last failure, with what was tried.
      const always = async () => {
        throw new Error("not yet")
      }
      const failed: any = await retryWithDelays(always, { delaysMs: [5, 6], sleep, retryable: () => true }).catch((e) => e)
      expect(failed.message).toBe("not yet")
      expect(failed).toMatchObject({ retry_attempts: 3, retry_waited_ms: 11 })
      expect(slept).toEqual([5, 6])

      // No gaps: one try.
      calls = 0
      await expect(retryWithDelays(flaky, { delaysMs: [], sleep, retryable: () => true })).rejects.toThrow("not yet")
      expect(calls).toBe(1)
    })
  })

  it("books from a recorded warehouse name without registering again", async () => {
    stub.registeredWarehouses.add("Recorded Name")
    await adapter().createShipment(shipment({ b2b_pickup_location_name: "Recorded Name" }))
    expect(stub.warehouseCalls).toBe(0)
    expect(stub.lastManifest!.pickup_location_name).toBe("Recorded Name")
  })

  it("still books when the warehouse is already on the account (registration refused)", async () => {
    stub.registeredWarehouses.add("Test Warehouse Testpur")
    const result = await adapter().createShipment(shipment())
    expect(stub.warehouseCalls).toBe(1)
    expect(result.awb).toBe("900000001")
  })

  it("says so, and books nothing, when the recorded warehouse is not on the B2B account", async () => {
    const attempt = adapter().createShipment(shipment({ b2b_pickup_location_name: "Nobody Knows" }))
    await expect(attempt).rejects.toThrow(
      'Delhivery B2B does not have the ship-from "Nobody Knows" on its B2B account, so nothing was booked.'
    )
    expect(stub.manifestPosts).toBe(0)
  })

  it("refuses before any call when the ship-from cannot be registered", async () => {
    const from = { ...shipment().from, phone: "", address_1: "" }
    await expect(adapter().createShipment(shipment({ from }))).rejects.toThrow(
      "this one cannot be registered: its address, phone is missing"
    )
    expect(stub.logins).toBe(0)
  })

  it("survives quotes and Python-looking words in a name or description", async () => {
    await adapter().createShipment(
      shipment({
        to: {
          name: 'Asha "True" Textiles',
          phone: "9111111111",
          address_1: "2 None Street, False Lane",
          city: "Delhi",
          state: "Delhi",
          pincode: "110001",
        },
      })
    )
    expect(stub.lastManifest!.dropoff_location).toMatchObject({
      consignee_name: 'Asha "True" Textiles',
      address: "2 None Street, False Lane",
    })
  })

  it("says plainly that the wallet is empty when the booking job fails on it", async () => {
    for (const where of ["data", "top"] as const) {
      resetDelhiveryB2bStub()
      clearDelhiveryB2bTokenCache()
      stub.walletEmpty = where
      const attempt = adapter().createShipment(shipment())
      await expect(attempt).rejects.toThrow(DelhiveryB2bApiError)
      await expect(attempt).rejects.toThrow(DELHIVERY_B2B_WALLET_MESSAGE)
      // Delhivery's own words are kept beside ours.
      await expect(attempt).rejects.toThrow(STUB_WALLET_REASON)
      // It failed fast: it did not poll on as if the job were still pending.
      expect(stub.jobs.get("stub-job-1")!.polls).toBe(2)
    }
  })

  it("sends the e-way bill on the invoice when there is one", async () => {
    await adapter().createShipment(shipment({ eway_bill: "123456789012" }))
    expect(stub.lastManifest!.invoices[0].ewaybill).toBe("123456789012")
  })

  it("refuses a booking with no invoice value before calling Delhivery", async () => {
    await expect(
      adapter().createShipment(shipment({ items: [{ name: "Sample", quantity: 1, unit_price: 0 }] }))
    ).rejects.toThrow("needs an invoice value")
    expect(stub.logins).toBe(0)
  })
})

describe("DelhiveryB2bProviderAdapter — a job that takes longer than the wait", () => {
  it("waits about 45 s by default, with growing gaps", async () => {
    expect(DEFAULT_MANIFEST_POLL_DELAYS_MS.reduce((a, b) => a + b, 0)).toBe(45000)
    const slept: number[] = []
    stub.pendingPolls = 6
    const result = await adapter({ sleep: async (ms: number) => void slept.push(ms) }).createShipment(shipment())
    expect(result.awb).toBe("900000001")
    // The live job needed more than the old 15 s; this one came on the 7th read.
    expect(slept).toEqual(DEFAULT_MANIFEST_POLL_DELAYS_MS.slice(0, 6))
  })

  it("throws a pending-booking error carrying the job id, not a plain failure", async () => {
    stub.pendingPolls = 99
    const attempt = adapter({ manifestPollAttempts: 3 }).createShipment(shipment())
    await expect(attempt).rejects.toThrow(DelhiveryB2bPendingBookingError)
    await expect(attempt).rejects.toThrow("job stub-job-1")
    await expect(attempt).rejects.toThrow("The booking may still go through")
    await attempt.catch((e) =>
      expect(e.pending_booking).toEqual({ carrier: "delhivery", account: "b2b", job_id: "stub-job-1" })
    )
  })

  it("picks that job up later and books nothing new", async () => {
    stub.pendingPolls = 2
    await expect(
      adapter({ manifestPollAttempts: 2 }).createShipment(shipment())
    ).rejects.toThrow(DelhiveryB2bPendingBookingError)
    expect(stub.manifestPosts).toBe(1)

    const resumed = await adapter().createShipment(shipment({ pending_booking_ref: "stub-job-1" }))
    expect(resumed.awb).toBe("900000001")
    expect(resumed.provider_refs).toMatchObject({ job_id: "stub-job-1", b2b_warehouse_name: "Test Warehouse Testpur" })
    // Still one booking on the carrier's side, and no second registration.
    expect(stub.manifestPosts).toBe(1)
    expect(stub.warehouseCalls).toBe(1)
  })

  it("reports the failure when the picked-up job turns out to have failed", async () => {
    stub.pendingPolls = 1
    await expect(
      adapter({ manifestPollAttempts: 1 }).createShipment(shipment())
    ).rejects.toThrow(DelhiveryB2bPendingBookingError)
    stub.walletEmpty = "data"
    await expect(
      adapter().createShipment(shipment({ pending_booking_ref: "stub-job-1" }))
    ).rejects.toThrow(DELHIVERY_B2B_WALLET_MESSAGE)
  })
})

describe("DelhiveryB2bProviderAdapter — collect on delivery, who pays the freight, insurance", () => {
  const billing = {
    name: "Test Payer",
    company: "Test Co",
    consignor: "Test Sender",
    address: "3 Bill Road",
    city: "Delhi",
    state: "Delhi",
    pincode: "110001",
    phone: "9222222222",
  }

  it("collect on delivery: payment mode cod and the amount", async () => {
    const result = await adapter().createShipment(shipment({ payment_mode: "cod", cod_amount: 4500 }))
    expect(stub.lastManifest).toMatchObject({ payment_mode: "cod", cod_amount: "4500" })
    expect(result.provider_refs).toMatchObject({ cod_amount: 4500 })
    // The cost recorded on the booking was quoted the same way.
    expect(stub.lastEstimateBody).toMatchObject({ payment_mode: "cod", cod_amount: 4500 })
  })

  it("collect on delivery with no amount is refused before any call", async () => {
    await expect(adapter().createShipment(shipment({ payment_mode: "cod" }))).rejects.toThrow(
      "Collect on delivery needs the amount to collect"
    )
    expect(stub.logins).toBe(0)
  })

  it("consignee pays the freight: fod with the full billing address", async () => {
    const result = await adapter().createShipment(
      shipment({ freight_mode: "fod", billing_address: { ...billing, gst_number: TEST_GST } })
    )
    expect(stub.lastManifest).toMatchObject({
      freight_mode: "fod",
      billing_address: {
        name: "Test Payer",
        company: "Test Co",
        consignor: "Test Sender",
        address: "3 Bill Road",
        city: "Delhi",
        state: "Delhi",
        pin: "110001",
        phone: "9222222222",
      },
    })
    expect(result.provider_refs).toMatchObject({ freight_mode: "fod" })
  })

  it("freight paid at pickup: fop", async () => {
    await adapter().createShipment(shipment({ freight_mode: "fop", billing_address: billing }))
    expect(stub.lastManifest!.freight_mode).toBe("fop")
  })

  it("to-pay without a complete billing address is refused, naming what is missing", async () => {
    const attempt = adapter().createShipment(
      shipment({ freight_mode: "fod", billing_address: { ...billing, company: "", pincode: " " } })
    )
    await expect(attempt).rejects.toThrow(
      "When the consignee pays the freight, Delhivery B2B needs a complete billing address. Missing: company, pincode."
    )
    await expect(adapter().createShipment(shipment({ freight_mode: "fod" }))).rejects.toThrow(
      "Missing: name, company, consignor, address, city, state, pincode, phone."
    )
    expect(stub.logins).toBe(0)
  })

  it("an unknown freight option, or a billing address with none, is refused", async () => {
    await expect(adapter().createShipment(shipment({ freight_mode: "cash" }))).rejects.toThrow(
      'Unknown freight option "cash"'
    )
    await expect(adapter().createShipment(shipment({ billing_address: billing }))).rejects.toThrow(
      "A billing address was given but no freight option"
    )
  })

  it("insurance: rov_insurance true on the booking, and priced on the real value", async () => {
    const result = await adapter().createShipment(shipment({ insurance: true }))
    expect(stub.lastManifest!.rov_insurance).toBe("true")
    expect(result.provider_refs).toMatchObject({ insured: true })
    expect(stub.lastEstimateBody).toMatchObject({ rov_insurance: true, inv_amount: 10000 })
  })

  it("#3027 to-pay: the payer's GST number goes on the wire as gst_number, never gstin", async () => {
    await adapter().createShipment(
      // Typed the way people type it: lower case, with spaces.
      shipment({ freight_mode: "fod", billing_address: { ...billing, gst_number: " 22aaaaa0000a 1z5 " } })
    )
    expect(stub.lastManifest!.billing_address).toEqual({
      name: "Test Payer",
      company: "Test Co",
      consignor: "Test Sender",
      address: "3 Bill Road",
      city: "Delhi",
      state: "Delhi",
      pin: "110001",
      phone: "9222222222",
      gst_number: TEST_GST,
    })
    expect(stub.lastManifest!.billing_address).not.toHaveProperty("gstin")
    expect(stub.manifestPosts).toBe(1)
  })

  it("#3027 to-pay: a PAN is accepted in place of a GST number", async () => {
    await adapter().createShipment(shipment({ freight_mode: "fod", billing_address: { ...billing, pan: "aaaaa0000a" } }))
    expect(stub.lastManifest!.billing_address).toMatchObject({ pan: TEST_PAN })
    expect(stub.lastManifest!.billing_address).not.toHaveProperty("gst_number")
  })

  it("#3027 to-pay with neither is refused before any call, in plain words", async () => {
    const attempt = adapter().createShipment(shipment({ freight_mode: "fod", billing_address: billing }))
    await expect(attempt).rejects.toThrow(
      "A to-pay booking (the consignee pays the freight) needs the GST number or the PAN of whoever pays. Add gst_number (or pan) to the billing address and book again. Nothing was booked."
    )
    expect(stub.logins).toBe(0)
    expect(stub.warehouseCalls).toBe(0)
    expect(stub.manifestPosts).toBe(0)
  })

  it("#3027 a tax id in the wrong shape is refused before any call, and not sent", async () => {
    await expect(
      adapter().createShipment(shipment({ freight_mode: "fod", billing_address: { ...billing, gst_number: "12345" } }))
    ).rejects.toThrow('"12345" is not a GST number')
    await expect(
      adapter().createShipment(shipment({ freight_mode: "fod", billing_address: { ...billing, pan: "NOTAPAN" } }))
    ).rejects.toThrow('"NOTAPAN" is not a PAN')
    // A good PAN does not excuse a bad GST number: it would be sent.
    await expect(
      adapter().createShipment(
        shipment({ freight_mode: "fod", billing_address: { ...billing, gst_number: "12345", pan: TEST_PAN } })
      )
    ).rejects.toThrow("is not a GST number")
    expect(stub.logins).toBe(0)
  })

  it("#3027 paid at pickup: no tax id is demanded, and one given is still sent", async () => {
    await adapter().createShipment(shipment({ freight_mode: "fop", billing_address: billing }))
    expect(stub.lastManifest!.billing_address).not.toHaveProperty("gst_number")
    await adapter().createShipment(
      shipment({ freight_mode: "fop", billing_address: { ...billing, gst_number: TEST_GST } })
    )
    expect(stub.lastManifest!.billing_address.gst_number).toBe(TEST_GST)
  })

  it("#3027 reads a GST number and a PAN as pure functions", () => {
    expect(normalizeGstNumber(" 22aaaaa0000a1z5 ")).toBe(TEST_GST)
    expect(normalizeGstNumber("22AAAAA0000A1Z")).toBe("") // 14
    expect(normalizeGstNumber("AAAAAA0000A1Z55")).toBe("") // no state code
    expect(normalizeGstNumber(undefined)).toBe("")
    expect(normalizePan("aaaaa 0000 a")).toBe(TEST_PAN)
    expect(normalizePan("AAAA00000A")).toBe("")
    expect(normalizePan(null)).toBe("")
  })

  it("reads the choices as a pure function", () => {
    expect(
      delhiveryB2bBookingOptions(
        shipment({ freight_mode: "FOD", billing_address: { ...billing, gst_number: TEST_GST } })
      )
    ).toMatchObject({ freight_mode: "fod", billing_address: { pin: "110001", gst_number: TEST_GST } })
    expect(delhiveryB2bBookingOptions(shipment())).toEqual({ payment_mode: "prepaid", rov_insurance: false })
    expect(
      delhiveryB2bBookingOptions(shipment({ payment_mode: "cod", cod_amount: 10, insurance: true }))
    ).toEqual({ payment_mode: "cod", cod_amount: 10, rov_insurance: true })
  })

  it("a quote passes the same choices to the estimate", async () => {
    await adapter().getRates({
      origin_pincode: "176215",
      destination_pincode: "110001",
      weight_grams: 25000,
      cod: true,
      cod_amount: 900,
      insurance: true,
      declared_value: 30000,
    })
    expect(stub.lastEstimateBody).toMatchObject({
      payment_mode: "cod",
      cod_amount: 900,
      rov_insurance: true,
      inv_amount: 30000,
      // The estimate takes only fod, whoever pays in the end.
      freight_mode: "fod",
    })
  })
})

describe("delhiveryB2bWarehouseName", () => {
  it("is the business name and the city", () => {
    expect(delhiveryB2bWarehouseName({ business: "Made-Up Weavers", city: "Testpur" })).toBe(
      "Made-Up Weavers Testpur"
    )
  })

  it("does not repeat a city the name already ends with", () => {
    expect(delhiveryB2bWarehouseName({ business: "Acme Testpur", city: "testpur" })).toBe("Acme Testpur")
  })

  it("keeps only safe characters and at most 50 of them", () => {
    expect(delhiveryB2bWarehouseName({ business: "  A/B  (Unit #2), Co.  ", city: "New\tTown" })).toBe(
      "A B Unit 2 Co. New Town"
    )
    expect(delhiveryB2bWarehouseName({ business: "x".repeat(80), city: "Testpur" }).length).toBe(50)
  })

  it("is stable: the same inputs always give the same name", () => {
    const a = delhiveryB2bWarehouseName({ business: "Made-Up Weavers", city: "Testpur" })
    expect(delhiveryB2bWarehouseName({ business: " Made-Up  Weavers ", city: " Testpur" })).toBe(a)
    expect(delhiveryB2bWarehouseName({ business: "", city: "" })).toBe("")
  })
})

describe("DelhiveryB2bProviderAdapter — after booking (stub only)", () => {
  const booked = async () => {
    const a = adapter()
    const result = await a.createShipment(shipment())
    return { a, ref: { awb: result.awb, provider_refs: result.provider_refs } }
  }

  it("fetches the label link (an array of URL strings)", async () => {
    const { a, ref } = await booked()
    expect(await a.getLabel(ref)).toMatchObject({
      label_url: "https://stub.invalid/labels/900000001.pdf",
      format: "pdf",
    })
  })

  it("tracks by LR number into the shared shape", async () => {
    const { a, ref } = await booked()
    const t = await a.track({ awb: ref.awb })
    expect(t).toMatchObject({ carrier: "delhivery", awb: "900000001", current_status: "MANIFESTED" })
    expect(t.events).toEqual([
      {
        timestamp: "2026-01-01T10:00:00Z",
        status: "Shipment manifested",
        location: "Stub Hub",
        scan_type: "created",
      },
    ])
  })

  it("cancels once, and reports the carrier's refusal the second time", async () => {
    const { a, ref } = await booked()
    const cancelled = await a.cancelShipment(ref)
    expect(cancelled.success).toBe(true)
    expect(cancelled.raw).toMatchObject({ success: true, data: "For LR 900000001, Shipment has been cancelled." })
    // Tracking lags behind a cancel: it is not the proof of one.
    expect((await a.track(ref)).current_status).toBe("MANIFESTED")
    await expect(a.cancelShipment(ref)).rejects.toThrow("already cancelled")
  })

  it("books a pickup against the B2B account's own name for the ship-from", async () => {
    const { a, ref } = await booked()
    const pickup = await a.schedulePickup({
      // The retail registry's name: not what the B2B account knows it by.
      pickup_location_name: "warehouse-RETAIL01",
      pickup_date: "2026-01-05",
      pickup_time: "14:00",
      ref,
    })
    expect(pickup).toMatchObject({ scheduled_date: "2026-01-05", token: "4242" })
    expect(stub.lastPickupBody).toEqual({
      client_warehouse: "Test Warehouse Testpur",
      pickup_date: "2026-01-05",
      start_time: "14:00:00",
      expected_package_count: 1,
    })
  })

  describe("#3027 a pickup is asked for once per shipment and day", () => {
    const ask = (a: DelhiveryB2bProviderAdapter, ref: any, over: Record<string, any> = {}) =>
      a.schedulePickup({
        pickup_location_name: "warehouse-RETAIL01",
        pickup_date: "2026-01-05",
        pickup_time: "14:00",
        ref,
        ...over,
      })

    it("the second ask for the same LR and day files nothing and returns the first answer", async () => {
      const { a, ref } = await booked()
      const first = await ask(a, ref)
      // Another time of day is still the same pickup: Delhivery picks the slot.
      const second = await ask(a, ref, { pickup_time: "16:00" })
      expect(stub.pickupPosts).toBe(1)
      expect(second).toMatchObject({ scheduled_date: "2026-01-05", token: first.token })
      expect(second.raw).toMatchObject({ already_requested: true, source: "this_process" })
      // Also through a new adapter instance: the resolver builds one per call.
      await ask(adapter(), ref)
      expect(stub.pickupPosts).toBe(1)
    })

    it("two asks at the same moment (a double click) file one request", async () => {
      const { a, ref } = await booked()
      const [x, y] = await Promise.all([ask(a, ref), ask(a, ref)])
      expect(stub.pickupPosts).toBe(1)
      expect(x.token).toBe(y.token)
    })

    it("another day, or another shipment, is a new request", async () => {
      const { a, ref } = await booked()
      await ask(a, ref)
      await ask(a, ref, { pickup_date: "2026-01-06" })
      expect(stub.pickupPosts).toBe(2)
      const other = await a.createShipment(
        shipment({ reference_id: "INV-TEST-2", b2b_pickup_location_name: "Test Warehouse Testpur" })
      )
      await ask(a, { awb: other.awb, provider_refs: other.provider_refs })
      expect(stub.pickupPosts).toBe(3)
    })

    it("the pickup recorded on the shipment (handed back by the caller) is not asked for again", async () => {
      const { a, ref } = await booked()
      const again = await ask(a, ref, { previous_pickup: { date: "2026-01-05", token: "4242" } })
      expect(stub.pickupPosts).toBe(0)
      expect(again).toEqual({
        scheduled_date: "2026-01-05",
        token: "4242",
        raw: { already_requested: true, source: "recorded" },
      })
      // Recorded for another day: this is a new request.
      await ask(a, ref, { previous_pickup: { date: "2026-01-02" } })
      expect(stub.pickupPosts).toBe(1)
    })

    it("a refused request is forgotten, so it can be asked again", async () => {
      const { a, ref } = await booked()
      const wrong = { ...ref, provider_refs: { ...ref.provider_refs, b2b_warehouse_name: "Not Registered" } }
      await expect(ask(a, wrong)).rejects.toThrow("Client warehouse not found")
      expect(stub.pickupPosts).toBe(0)
      expect(await ask(a, ref)).toMatchObject({ token: "4242" })
      expect(stub.pickupPosts).toBe(1)
    })

    it("reads a recorded pickup day from a date string, a timestamp or a Date", () => {
      expect(pickupDay("2026-01-05")).toBe("2026-01-05")
      expect(pickupDay("2026-01-05T08:30:00.000Z")).toBe("2026-01-05")
      expect(pickupDay(new Date(Date.UTC(2026, 0, 5)))).toBe("2026-01-05")
      expect(pickupDay("")).toBe("")
      expect(pickupDay(null)).toBe("")
      expect(pickupDay("tomorrow")).toBe("")
    })
  })

  it("will not send a B2C waybill to the B2B API", async () => {
    await expect(adapter().cancelShipment({ awb: "12345678901234" })).rejects.toThrow("not an LR number")
    expect(stub.logins).toBe(0)
  })
})

describe("DelhiveryB2bClient — the booking request the live API accepts", () => {
  const manifest = (over: Record<string, any> = {}) => ({
    order_id: "INV-TEST-1",
    pickup_location_name: "Test Warehouse",
    payment_mode: "prepaid" as const,
    weight_g: 12000,
    description: "Cotton fabric",
    dropoff_location: {
      consignee_name: "Test Buyer",
      address: "2 Sample Street",
      city: "Delhi",
      state: "Delhi",
      zip: "110001",
      phone: "9111111111",
    },
    invoices: [{ inv_num: "INV-TEST-1", inv_amt: 500 }],
    dimensions: [{ length_cm: 40, width_cm: 30, height_cm: 30, box_count: 1 }],
    ...over,
  })
  beforeEach(() => {
    stub.registeredWarehouses.add("Test Warehouse")
  })

  /** Capture the raw multipart parts, before the stub decodes them. */
  const capturing = () => {
    const parts: Record<string, string> = {}
    const inner = createDelhiveryB2bStubFetch()
    const fetchImpl = async (input: string, init?: Record<string, any>) => {
      if (String(input).endsWith("/manifest") && init?.method === "POST") {
        init.body.forEach((v: any, k: string) => (parts[k] = String(v)))
      }
      return inner(input, init)
    }
    return { parts, fetchImpl }
  }

  it("writes the structured parts as Python literals, not JSON", async () => {
    const { parts, fetchImpl } = capturing()
    await client({ fetchImpl }).createManifest(manifest())
    expect(parts.shipment_details).toContain('"master": False')
    expect(parts.shipment_details).not.toMatch(/\bfalse\b|\btrue\b|\bnull\b/)
    expect(parts.pickup_location_name).toBe("Test Warehouse")
    expect(parsePyLiteral(parts.dimensions)).toEqual([
      { box_count: 1, length: 40, width: 30, height: 30 },
    ])
  })

  it("reads the finished job: status Complete, the LR number and its waybills", async () => {
    const result = await client().createManifest(manifest())
    expect(result).toMatchObject({
      job_id: "stub-job-1",
      lrnum: "900000001",
      master_waybill: "M900000001",
      doc_waybill: "D900000001",
      waybills: ["W900000001"],
    })
    expect(result.raw.status).toBe("Complete")
  })

  it("is refused at once, like the live API, when the warehouse name is not registered", async () => {
    await expect(
      client().createManifest(manifest({ pickup_location_name: "Nobody Knows" }))
    ).rejects.toThrow("FAAS: warehouseNobody Knows has not been configured")
    expect(stub.manifestPosts).toBe(0)
  })

  it("an inline ship-from passes the validator and then fails in the job, as it did live", async () => {
    // Why the booking path never sends it: post it by hand and watch the job fail.
    const inner = createDelhiveryB2bStubFetch()
    const inline = async (input: string, init?: Record<string, any>) => {
      if (String(input).endsWith("/manifest") && init?.method === "POST") {
        const form = new FormData()
        init.body.forEach((v: any, k: string) => {
          if (k !== "pickup_location_name") form.append(k, String(v))
        })
        form.append(
          "pickup_location_detail",
          pyLiteral({
            shipper: "Test Warehouse",
            address: "1 Test Road",
            city: "Testpur",
            region: "Himachal Pradesh",
            pin: "176215",
            phone: "9000000000",
          })
        )
        return inner(input, { ...init, body: form })
      }
      return inner(input, init)
    }
    const attempt = client({ fetchImpl: inline }).createManifest(manifest())
    await expect(attempt).rejects.toThrow("ClientWarehouse matching query does not exist")
    await attempt.catch((e) => expect(isUnknownWarehouseReason(e.message)).toBe(true))
  })

  it("is refused, like the live API, when a structured part carries a JSON boolean", async () => {
    const inner = createDelhiveryB2bStubFetch()
    // The old client: JSON.stringify on each part.
    const jsonParts = async (input: string, init?: Record<string, any>) => {
      if (String(input).endsWith("/manifest") && init?.method === "POST") {
        const form = new FormData()
        init.body.forEach((v: any, k: string) => {
          const text = String(v)
          form.append(k, /^[[{]/.test(text) ? JSON.stringify(parsePyLiteral(text)) : text)
        })
        return inner(input, { ...init, body: form })
      }
      return inner(input, init)
    }
    await expect(client({ fetchImpl: jsonParts }).createManifest(manifest())).rejects.toThrow(
      "shipment_details: value is not a valid list"
    )
    expect(stub.jobs.size).toBe(0)
  })

  it("is refused when the body is JSON instead of a multipart form", async () => {
    const inner = createDelhiveryB2bStubFetch()
    const asJson = async (input: string, init?: Record<string, any>) =>
      String(input).endsWith("/manifest") && init?.method === "POST"
        ? inner(input, { ...init, body: JSON.stringify({ weight: 12000 }) })
        : inner(input, init)
    await expect(client({ fetchImpl: asJson }).createManifest(manifest())).rejects.toThrow(
      "field required"
    )
  })

  it("needs a billing address once freight is pay-on-delivery", async () => {
    await expect(client().createManifest(manifest({ freight_mode: "fod" }))).rejects.toThrow(
      "Billing address is mandatory when freight mode is FoD or FoP"
    )
  })

  it("#3027 to-pay needs the payer's tax id under gst_number; gstin does not count (as live)", async () => {
    const bill = {
      name: "Test Payer",
      company: "Test Co",
      consignor: "Test Sender",
      address: "3 Bill Road",
      city: "Delhi",
      state: "Delhi",
      pin: "110001",
      phone: "9222222222",
    }
    await expect(
      client().createManifest(manifest({ freight_mode: "fod", billing_address: bill }))
    ).rejects.toThrow(STUB_TAX_ID_REASON)
    await expect(
      client().createManifest(manifest({ freight_mode: "fod", billing_address: { ...bill, gstin: TEST_GST } as any }))
    ).rejects.toThrow(STUB_TAX_ID_REASON)
    const ok = await client().createManifest(
      manifest({ freight_mode: "fod", billing_address: { ...bill, gst_number: TEST_GST } })
    )
    expect(ok.lrnum).toBe("900000001")
  })

  it("#3027 warehouse registration: the ISO code would be refused, so India is what is sent", async () => {
    const warehouse = {
      name: "Third Place",
      pin_code: "176215",
      city: "Testpur",
      state: "Himachal Pradesh",
      address: "1 Test Road",
      contact_person: "Tester",
      phone_number: "9000000000",
    }
    // What the client sent before: the country as given.
    const inner = createDelhiveryB2bStubFetch()
    const asGiven = async (input: string, init?: Record<string, any>) => {
      if (String(input).includes("/client-warehouse/create/")) {
        const body = JSON.parse(init!.body)
        return inner(input, {
          ...init,
          body: JSON.stringify({ ...body, country: "IN", ret_address: { ...body.ret_address, country: "IN" } }),
        })
      }
      return inner(input, init)
    }
    await expect(client({ fetchImpl: asGiven }).createWarehouse({ ...warehouse, country: "IN" })).rejects.toThrow(
      "We are not operational in IN"
    )
    await client().createWarehouse({ ...warehouse, country: "IN" })
    expect(stub.lastWarehouseBody.country).toBe("India")
    expect(stub.lastWarehouseBody.ret_address.country).toBe("India")
  })

  it("registers a warehouse only with a return address and a real boolean", async () => {
    const inner = createDelhiveryB2bStubFetch()
    // The body this client sent before the live test: no return address.
    const oldBody = async (input: string, init?: Record<string, any>) => {
      if (String(input).includes("/client-warehouse/create/")) {
        const { ret_address, same_as_fwd_add, ...rest } = JSON.parse(init!.body)
        return inner(input, { ...init, body: JSON.stringify({ ...rest, same_as_fwd_add: "true" }) })
      }
      return inner(input, init)
    }
    const warehouse = {
      name: "Second Place",
      pin_code: "176215",
      city: "Testpur",
      state: "Himachal Pradesh",
      address: "1 Test Road",
      contact_person: "Tester",
      phone_number: "9000000000",
    }
    await expect(client({ fetchImpl: oldBody }).createWarehouse(warehouse)).rejects.toThrow(
      "same_as_fwd_add: value is not a valid boolean"
    )
    const reply = await client().createWarehouse(warehouse)
    expect(reply.data).toMatchObject({ success: true, message: "Create successful!" })
    expect(reply.data.result).toMatchObject({ name: "Second Place", product_type: "B2B" })
  })
})

describe("pyLiteral", () => {
  it("writes booleans and null the Python way, at any depth", () => {
    expect(pyLiteral(true)).toBe("True")
    expect(pyLiteral(false)).toBe("False")
    expect(pyLiteral(null)).toBe("None")
    expect(pyLiteral(undefined)).toBe("None")
    expect(pyLiteral([{ a: [true, { b: false, c: null }] }])).toBe(
      '[{"a": [True, {"b": False, "c": None}]}]'
    )
  })

  it("writes numbers plainly and never emits NaN or Infinity", () => {
    expect(pyLiteral(12000)).toBe("12000")
    expect(pyLiteral(12.5)).toBe("12.5")
    expect(pyLiteral(NaN)).toBe("None")
    expect(pyLiteral(Infinity)).toBe("None")
  })

  it("keeps strings double-quoted and escaped, even when they look like literals", () => {
    expect(pyLiteral("True")).toBe('"True"')
    expect(pyLiteral('He said "no"')).toBe('"He said \\"no\\""')
    expect(pyLiteral("back\\slash")).toBe('"back\\\\slash"')
    expect(pyLiteral("line\nbreak")).toBe('"line\\nbreak"')
    expect(pyLiteral("it's")).toBe('"it\'s"')
  })

  it("drops undefined keys and keeps empty containers", () => {
    expect(pyLiteral({ a: 1, b: undefined })).toBe('{"a": 1}')
    expect(pyLiteral({ waybills: [] })).toBe('{"waybills": []}')
    expect(pyLiteral({})).toBe("{}")
  })

  it("round-trips through a Python-literal reader", () => {
    const value = {
      name: 'Asha "True" None, False',
      nested: [{ ok: true, no: false, nothing: null, n: 3.5, s: "a\\b" }],
      list: [],
    }
    expect(parsePyLiteral(pyLiteral(value))).toEqual(value)
  })

  it("the reader refuses JSON spellings, as the live API does", () => {
    expect(() => parsePyLiteral('[{"master": false}]')).toThrow()
    expect(() => parsePyLiteral('{"a": null}')).toThrow()
    expect(parsePyLiteral('{"a": "false null true"}')).toEqual({ a: "false null true" })
  })
})

describe("booking-job failure", () => {
  it("reads a failed job, and does not mistake a pending one for it", () => {
    expect(manifestJobFailed({ reason: "anything", status: "Failed", job_id: "j" })).toBe(true)
    expect(manifestJobFailed({ reason: "anything", job_id: "j" })).toBe(true)
    expect(manifestJobFailed({ status: "Pending" })).toBe(false)
    expect(manifestJobFailed({ status: "In Progress", reason: "queued" })).toBe(false)
    expect(manifestJobFailed({ status: "Complete", lrnum: "900000001" })).toBe(false)
    expect(manifestJobFailed({})).toBe(false)
  })

  it("turns a wallet reason into what to do, once", () => {
    const plain = plainDelhiveryB2bReason(STUB_WALLET_REASON)
    expect(plain).toContain(DELHIVERY_B2B_WALLET_MESSAGE)
    expect(plain).toContain(STUB_WALLET_REASON)
    expect(plainDelhiveryB2bReason(plain)).toBe(plain)
    expect(plainDelhiveryB2bReason("Pickup location X not found")).toBe("Pickup location X not found")
  })
})

describe("pure readers", () => {
  it("normalises tracking, wherever the status and scans sit", () => {
    const nested = normalizeDelhiveryB2bTracking(
      {
        wbns: [
          {
            status: { status: "In-Transit" },
            scans: [
              { scan_timestamp: "2026-01-01T08:00:00Z", status: "Picked up", location: "A" },
              { scan_timestamp: "2026-01-02T08:00:00Z", status: "In-Transit", location: "B" },
            ],
          },
        ],
      },
      "900000001"
    )
    expect(nested.current_status).toBe("In-Transit")
    expect(nested.awb).toBe("900000001")
    expect(nested.events.map((e) => e.location)).toEqual(["B", "A"])
    expect(nested.events.map((e) => e.scan_type)).toEqual(["in_transit", "picked_up"])
  })

  it("reads the live tracking shape: one entry per box with its latest scan", () => {
    const live = normalizeDelhiveryB2bTracking(
      {
        lrnum: "900000001",
        status: "MANIFESTED",
        mcount: 2,
        wbns: [
          { status: "MANIFESTED", location: "Hub A", wbn: "W1", count: 1, lrnum: "900000001", manifested_date: "2026-01-01T09:00:00Z", scan_remark: "Shipment manifested", scan_timestamp: "2026-01-01T09:00:00Z" },
          { status: "IN TRANSIT", location: "Hub B", wbn: "W2", count: 1, lrnum: "900000001", manifested_date: "2026-01-01T09:00:00Z", scan_remark: "Bag received", scan_timestamp: "2026-01-02T09:00:00Z" },
        ],
      },
      "900000001"
    )
    expect(live.current_status).toBe("MANIFESTED")
    expect(live.awb).toBe("900000001")
    expect(live.events.map((e) => [e.status, e.location, e.scan_type])).toEqual([
      ["Bag received", "Hub B", "in_transit"],
      ["Shipment manifested", "Hub A", "created"],
    ])
  })

  it("marks a return so the shared status mapping reads it as RTO", () => {
    expect(normalizeDelhiveryB2bTracking({ status: "Returned" }, "900000001").current_status).toBe(
      "RTO Returned"
    )
    expect(normalizeDelhiveryB2bTracking({ status: "RTO-in transit" }, "9").current_status).toBe(
      "RTO-in transit"
    )
    expect(normalizeDelhiveryB2bTracking({}, "900000001").current_status).toBe("Unknown")
  })

  it("finds the first link in a label response of any shape", () => {
    expect(firstUrl(["https://a.invalid/1.pdf"])).toBe("https://a.invalid/1.pdf")
    expect(firstUrl({ urls: [{ label: "https://a.invalid/2.pdf" }] })).toBe("https://a.invalid/2.pdf")
    expect(firstUrl({ message: "not ready" })).toBeUndefined()
  })
})
