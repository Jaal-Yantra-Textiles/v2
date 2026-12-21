import {
  clearDelhiveryB2bTokenCache,
  DEFAULT_MANIFEST_POLL_DELAYS_MS,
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
  DelhiveryB2bProviderAdapter,
  delhiveryB2bBookingOptions,
  delhiveryB2bWarehouseName,
  firstUrl,
  normalizeDelhiveryB2bTracking,
} from "../adapter"
import {
  createDelhiveryB2bStubFetch,
  delhiveryB2bStubState as stub,
  parsePyLiteral,
  resetDelhiveryB2bStub,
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
})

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
    const result = await adapter().createShipment(shipment({ freight_mode: "fod", billing_address: billing }))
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

  it("reads the choices as a pure function", () => {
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
