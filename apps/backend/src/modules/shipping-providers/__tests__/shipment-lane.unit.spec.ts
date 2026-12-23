import {
  b2bRoutingEnabled,
  delhiveryB2bConfig,
  dtdcB2bConfig,
  dtdcB2bService,
  isB2bLaneCarrier,
  laneForShipment,
} from "../shipment-lane"

describe("laneForShipment (#2949: above 10 kg chargeable is B2B)", () => {
  const env = {}

  it("exactly 10 kg stays B2C", () => {
    const info = laneForShipment({ weight_grams: 10000 }, env)
    expect(info.lane).toBe("b2c")
    expect(info.chargeable_kg).toBe(10)
    expect(info.threshold_kg).toBe(10)
  })

  it("10.01 kg is B2B", () => {
    const info = laneForShipment({ weight_grams: 10010 }, env)
    expect(info.lane).toBe("b2b")
    expect(info.chargeable_kg).toBe(10.01)
  })

  it("light parcels stay B2C", () => {
    expect(laneForShipment({ weight_grams: 500 }, env).lane).toBe("b2c")
    expect(laneForShipment({ weight_grams: 9990 }, env).lane).toBe("b2c")
  })

  it("a light but bulky box goes B2B on volumetric weight", () => {
    // 60 x 50 x 40 cm / 5000 = 24 kg volumetric, 3 kg actual.
    const info = laneForShipment(
      { weight_grams: 3000, dimensions_cm: { length: 60, width: 50, height: 40 } },
      env
    )
    expect(info.actual_kg).toBe(3)
    expect(info.volumetric_kg).toBe(24)
    expect(info.chargeable_kg).toBe(24)
    expect(info.lane).toBe("b2b")
  })

  it("volumetric weight of exactly 10 kg stays B2C", () => {
    // 50 x 50 x 20 / 5000 = 10 kg.
    const info = laneForShipment(
      { weight_grams: 2000, dimensions_cm: { length: 50, width: 50, height: 20 } },
      env
    )
    expect(info.chargeable_kg).toBe(10)
    expect(info.lane).toBe("b2c")
  })

  it("ignores a partial box instead of guessing a side", () => {
    const info = laneForShipment(
      { weight_grams: 4000, dimensions_cm: { length: 200, width: 200 } as any },
      env
    )
    expect(info.volumetric_kg).toBe(0)
    expect(info.lane).toBe("b2c")
  })

  it("no weight at all is B2C, not a crash", () => {
    expect(laneForShipment({}, env).lane).toBe("b2c")
    expect(laneForShipment({ weight_grams: null }, env).chargeable_kg).toBe(0)
  })

  it("reads the threshold and the divisor from env", () => {
    expect(laneForShipment({ weight_grams: 6000 }, { CARRIER_B2B_THRESHOLD_KG: "5" }).lane).toBe("b2b")
    expect(laneForShipment({ weight_grams: 12000 }, { CARRIER_B2B_THRESHOLD_KG: "20" }).lane).toBe("b2c")
    const info = laneForShipment(
      { weight_grams: 1000, dimensions_cm: { length: 40, width: 40, height: 40 } },
      { CARRIER_VOLUMETRIC_DIVISOR: "4000" }
    )
    expect(info.volumetric_kg).toBe(16)
  })
})

describe("B2B routing switch", () => {
  it("is off unless CARRIER_B2B_ROUTING says so", () => {
    expect(b2bRoutingEnabled({})).toBe(false)
    expect(b2bRoutingEnabled({ CARRIER_B2B_ROUTING: "0" })).toBe(false)
    expect(b2bRoutingEnabled({ CARRIER_B2B_ROUTING: "1" })).toBe(true)
    expect(b2bRoutingEnabled({ CARRIER_B2B_ROUTING: "true" })).toBe(true)
  })

  it("only DTDC and Delhivery have a B2B account", () => {
    expect(isB2bLaneCarrier("dtdc")).toBe(true)
    expect(isB2bLaneCarrier("Delhivery")).toBe(true)
    expect(isB2bLaneCarrier("shiprocket")).toBe(false)
    expect(isB2bLaneCarrier(null)).toBe(false)
  })
})

describe("dtdcB2bConfig", () => {
  const good = {
    DTDC_B2B_API_KEY: "test-b2b-key",
    DTDC_B2B_CUSTOMER_CODE: "TESTB2B",
    DTDC_CUSTOMER_CODE: "TESTB2C",
    DTDC_API_KEY: "test-b2c-key",
  }

  it("needs the B2B key and the B2B customer code", () => {
    const noCode = dtdcB2bConfig({ DTDC_B2B_API_KEY: "test-b2b-key" })
    expect(noCode.ok).toBe(false)
    expect((noCode as any).reason).toContain("missing DTDC_B2B_CUSTOMER_CODE")

    // The retail key alone is never a B2B account.
    const noKey = dtdcB2bConfig({ DTDC_API_KEY: "test-b2c-key", DTDC_CUSTOMER_CODE: "TESTB2C" })
    expect(noKey.ok).toBe(false)
    expect((noKey as any).reason).toContain("DTDC_B2B_API_KEY")

    const nothing = dtdcB2bConfig({})
    expect((nothing as any).reason).toContain("DTDC_B2B_API_KEY")
  })

  it("#3027: never borrows the retail customer code; the B2B key books under its own", () => {
    // The retail code is set, the B2B one is not: no B2B account, and the
    // reason names the variable to set. (Booking with the wrong code is
    // answered WRONG_INPUT / UNAUTHORIZED by DTDC.)
    const borrowed: any = dtdcB2bConfig({ DTDC_B2B_API_KEY: "test-b2b-key", DTDC_CUSTOMER_CODE: "TESTB2C" })
    expect(borrowed.ok).toBe(false)
    expect(borrowed.reason).toContain("missing DTDC_B2B_CUSTOMER_CODE")
    expect(borrowed.reason).toContain("the retail DTDC_CUSTOMER_CODE is not used in its place")
    expect(borrowed.reason).not.toContain("TESTB2C")
    // A blank value is not a code.
    expect(dtdcB2bConfig({ ...good, DTDC_B2B_CUSTOMER_CODE: "  " }).ok).toBe(false)

    const own: any = dtdcB2bConfig(good)
    expect(own.ok).toBe(true)
    expect(own.customer_code).toBe("TESTB2B")
    expect(own.api_key).toBe("test-b2b-key")
  })

  it("defaults to Ground Express and uses only B2B values", () => {
    const cfg = dtdcB2bConfig(good)
    expect(cfg).toMatchObject({
      ok: true,
      customer_code: "TESTB2B",
      api_key: "test-b2b-key",
      service_type: "GROUND_EXPRESS",
    })
  })

  it("accepts a spelled-out service and refuses one it does not know", () => {
    expect(dtdcB2bConfig({ ...good, DTDC_B2B_SERVICE_TYPE: "ground express" })).toMatchObject({
      ok: true,
      service_type: "GROUND_EXPRESS",
    })
    const bad = dtdcB2bConfig({ ...good, DTDC_B2B_SERVICE_TYPE: "SUPER CARGO" })
    expect(bad.ok).toBe(false)
    expect((bad as any).reason).toContain("SUPER CARGO")
  })
})

describe("dtdcB2bService", () => {
  it("replaces a B2C service with the B2B one", () => {
    expect(dtdcB2bService("B2C SMART EXPRESS", "GROUND_EXPRESS")).toBe("GROUND_EXPRESS")
    expect(dtdcB2bService(undefined, "GROUND_EXPRESS")).toBe("GROUND_EXPRESS")
    expect(dtdcB2bService("nonsense", "GROUND_EXPRESS")).toBe("GROUND_EXPRESS")
  })

  it("keeps a non-B2C service someone chose", () => {
    expect(dtdcB2bService("PRIORITY", "GROUND_EXPRESS")).toBe("PRIORITY")
  })
})

describe("delhiveryB2bConfig", () => {
  it("needs both the username and the password", () => {
    const cfg = delhiveryB2bConfig({ DELHIVERY_B2B_USERNAME: "someone" })
    expect(cfg.ok).toBe(false)
    expect((cfg as any).reason).toContain("DELHIVERY_B2B_PASSWORD")
  })

  it("does not read the B2C token as a B2B login", () => {
    expect(delhiveryB2bConfig({ DELHIVERY_API_TOKEN: "test-b2c-token" }).ok).toBe(false)
  })

  it("defaults the freight mode and label size", () => {
    expect(
      delhiveryB2bConfig({ DELHIVERY_B2B_USERNAME: "someone", DELHIVERY_B2B_PASSWORD: "pw" })
    ).toMatchObject({ ok: true, freight_mode: "fod", label_size: "a4", sandbox: false })
  })
})
