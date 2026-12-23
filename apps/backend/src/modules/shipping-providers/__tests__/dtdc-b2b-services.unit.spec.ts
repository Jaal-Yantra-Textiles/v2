import {
  DTDC_B2B_SERVICES,
  dtdcB2bServiceByName,
  dtdcB2bServiceForCourierId,
  dtdcB2bWire,
  dtdcB2bWireFetch,
  dtdcRefusalMessage,
  dtdcRefusalText,
  withDtdcB2bWire,
  withServiceOnWire,
} from "../dtdc-b2b-services"
import { B2B_COURIER_IDS, carrierForB2bCourierId, dtdcB2bService } from "../shipment-lane"

/** All values made up. Nothing here reaches DTDC. */
describe("the three DTDC B2B services", () => {
  it("are Ground Express (default), Priority and Premium, with stable row ids", () => {
    expect(DTDC_B2B_SERVICES.map((s) => [s.service, s.courier_id])).toEqual([
      ["GROUND_EXPRESS", "dtdc_b2b_ground_express"],
      ["PRIORITY", "dtdc_b2b_priority"],
      ["PREMIUM", "dtdc_b2b_premium"],
    ])
  })

  it("go on the wire as the live host takes them", () => {
    expect(DTDC_B2B_SERVICES.map((s) => dtdcB2bWire(s))).toEqual(["GROUND EXPRESS", "PRIORITY", "PREMIUM"])
    // Only the underscore was ever confirmed on the sandbox.
    expect(DTDC_B2B_SERVICES.map((s) => dtdcB2bWire(s, true))).toEqual(["GROUND_EXPRESS", "PRIORITY", "PREMIUM"])
  })

  it("are found by name in any spelling, or by row id", () => {
    for (const v of ["GROUND_EXPRESS", "ground express", " Ground-Express ", "dtdc_b2b_ground_express"]) {
      expect(dtdcB2bServiceByName(v)?.key).toBe("ground_express")
    }
    expect(dtdcB2bServiceByName("Premium")?.key).toBe("premium")
    expect(dtdcB2bServiceByName("DTDC_B2B_PRIORITY")?.key).toBe("priority")
  })

  it("are never a retail service, or one the account refused", () => {
    for (const v of ["B2C PRIORITY", "B2C PREMIUM", "EXPRESS", "STD EXP-A", "GROUND ECONOMY", "SMART EXPRESS", "", null, 7]) {
      expect(dtdcB2bServiceByName(v)).toBeNull()
    }
  })

  it("map a rate row id to its service, and to the carrier", () => {
    expect(dtdcB2bServiceForCourierId("dtdc_b2b_premium")?.service).toBe("PREMIUM")
    expect(dtdcB2bServiceForCourierId("dtdc_b2b_priority")?.service).toBe("PRIORITY")
    expect(dtdcB2bServiceForCourierId("dtdc_b2b_ground_express")?.service).toBe("GROUND_EXPRESS")
    // The plain id carries no service: the booking goes on the default.
    expect(dtdcB2bServiceForCourierId("dtdc_b2b")).toBeNull()
    expect(dtdcB2bServiceForCourierId("PREMIUM")).toBeNull()
    for (const id of ["dtdc_b2b", "dtdc_b2b_premium", "dtdc_b2b_priority", "dtdc_b2b_ground_express"]) {
      expect(carrierForB2bCourierId(id)).toBe("dtdc")
    }
    expect(carrierForB2bCourierId("delhivery_b2b")).toBe("delhivery")
    expect(carrierForB2bCourierId("dtdc_b2b_express")).toBeNull()
    expect(Object.keys(B2B_COURIER_IDS)).toHaveLength(5)
  })

  it("pick the chosen service, else the configured default", () => {
    expect(dtdcB2bService("dtdc_b2b_premium", "GROUND_EXPRESS")).toBe("PREMIUM")
    expect(dtdcB2bService("B2C SMART EXPRESS", "GROUND_EXPRESS")).toBe("GROUND_EXPRESS")
    expect(dtdcB2bService(null, "PRIORITY")).toBe("PRIORITY")
    expect(dtdcB2bService(undefined, "garbage")).toBe("GROUND_EXPRESS")
  })
})

describe("the wire value, set on the way out", () => {
  const recorder = () => {
    const calls: { url: string; body: any }[] = []
    const inner = async (url: string, init?: Record<string, any>) => {
      calls.push({ url, body: init?.body })
      return { ok: true }
    }
    return { calls, inner }
  }
  const SOFT = "https://dtdc.invalid/api/customer/integration/consignment/softdata"
  const body = () => JSON.stringify({ consignments: [{ service_type_id: "PRIORITY", weight: "12" }] })

  it("rewrites the service on the booking call only, inside a booking", async () => {
    const { calls, inner } = recorder()
    const send = dtdcB2bWireFetch(inner)
    await withDtdcB2bWire("PREMIUM", async () => {
      await send(SOFT, { method: "POST", body: body() })
      await send("https://dtdc.invalid/api/customer/integration/consignment/cancel", { method: "POST", body: body() })
    })
    expect(JSON.parse(calls[0].body).consignments[0]).toEqual({ service_type_id: "PREMIUM", weight: "12" })
    expect(calls[1].body).toBe(body())
  })

  it("touches nothing outside a booking, and passes on a body it cannot read", async () => {
    const { calls, inner } = recorder()
    const send = dtdcB2bWireFetch(inner)
    await send(SOFT, { method: "POST", body: body() })
    await withDtdcB2bWire("PREMIUM", () => send(SOFT, { body: "not json" }))
    expect(calls[0].body).toBe(body())
    expect(calls[1].body).toBe("not json")
  })

  it("does not mutate the caller's body", () => {
    const original = { consignments: [{ service_type_id: "PRIORITY" }] }
    expect(withServiceOnWire(original, "GROUND EXPRESS").consignments[0].service_type_id).toBe("GROUND EXPRESS")
    expect(original.consignments[0].service_type_id).toBe("PRIORITY")
    expect(withServiceOnWire({ AWBNo: ["X"] }, "PREMIUM")).toEqual({ AWBNo: ["X"] })
  })
})

describe("DTDC's refusals, in plain words", () => {
  const ctx = { service: "GROUND_EXPRESS", from_pincode: "176215", to_pincode: "110001" }

  it("no AWB series for the service on this account", () => {
    const msg = dtdcRefusalMessage("DTDC booking failed: NO_SERIES_AVAILABLE", { ...ctx, service: "EXPRESS" })!
    expect(msg).toContain("This DTDC account has no AWB numbers for its EXPRESS service, so nothing was booked.")
    expect(msg).toContain("It was not moved to another service.")
    expect(msg).toContain("(DTDC said: NO_SERIES_AVAILABLE)")
  })

  it("service not applicable for the pincode pair", () => {
    const msg = dtdcRefusalMessage(
      "DTDC booking failed: SERVICE TYPE 'SMART EXPRESS' NOT APPLICABLE FOR THIS PINCODE PAIR",
      ctx
    )!
    expect(msg).toContain("DTDC refused its SMART EXPRESS service between 176215 and 110001, so nothing was booked.")
    expect(msg).toContain("It was not moved to another service.")
    expect(dtdcRefusalMessage("SERVICE TYPE 'X' NOT APPLICABLE FOR THIS PINCODE PAIR")).toContain(
      "between these two pincodes"
    )
  })

  it("no transit time: a retail service asked of the B2B account", () => {
    const msg = dtdcRefusalMessage(
      "DTDC booking failed: TAT data not found for source pincode 176215, destination pincode 110001 and service type B2C PRIORITY",
      { ...ctx, service: "B2C PRIORITY" }
    )!
    expect(msg).toContain("This DTDC account has no B2C PRIORITY service between 176215 and 110001")
    expect(msg).toContain("nothing was booked")
  })

  it("the prepaid wallet is short, with the amount DTDC named", () => {
    const msg = dtdcRefusalMessage(
      "DTDC booking failed: Insufficient Amount!, Available Balance: 10.5, Amount to be added for this booking 1,234.50",
      ctx
    )!
    expect(msg).toContain("The DTDC wallet is short by ₹1,234.50 for this booking, so nothing was booked.")
    expect(msg).toContain("Add money to the DTDC wallet, then book again.")
    expect(dtdcRefusalMessage("Insufficient Amount!")).toContain(
      "The DTDC wallet does not have enough money for this booking"
    )
  })

  it("#3027: not authorised, naming the customer code as the likely cause, per account", () => {
    const b2b = dtdcRefusalMessage("DTDC booking failed: UNAUTHORIZED | WRONG_INPUT | UNAUTHORIZED", {
      ...ctx,
      account: "b2b",
    })!
    expect(b2b).toContain("DTDC refused this booking as not authorised, so nothing was booked.")
    expect(b2b).toContain("the customer code does not belong to the API key it was sent with")
    expect(b2b).toContain("Check that DTDC_B2B_CUSTOMER_CODE is the customer code DTDC issued with the B2B key")
    expect(b2b).toContain("It is not the retail DTDC_CUSTOMER_CODE.")
    expect(b2b).toContain("(DTDC said: UNAUTHORIZED | WRONG_INPUT | UNAUTHORIZED)")

    const retail = dtdcRefusalMessage("DTDC booking failed: WRONG_INPUT | Unauthorised", { account: "retail" })!
    expect(retail).toContain("Check that DTDC_CUSTOMER_CODE is the customer code DTDC issued with DTDC_API_KEY.")
    expect(retail).not.toContain("DTDC_B2B_CUSTOMER_CODE")

    expect(dtdcRefusalMessage("UNAUTHORIZED")).toContain("Check that the customer code is the one DTDC issued with this API key.")
    // WRONG_INPUT alone is some other bad field: passed on as DTDC said it.
    expect(dtdcRefusalMessage("DTDC booking failed: WRONG_INPUT", ctx)).toBeUndefined()
  })

  it("reads WRONG_INPUT / UNAUTHORIZED out of the reply, whichever key holds which", () => {
    for (const entry of [
      { success: false, reason: "WRONG_INPUT", message: "UNAUTHORIZED" },
      { success: false, reason: "UNAUTHORIZED", message: "WRONG_INPUT" },
    ]) {
      const text = dtdcRefusalText({ message: `DTDC booking failed: ${entry.message}`, raw: { data: [entry] } })
      expect(dtdcRefusalMessage(text, { account: "b2b" })).toContain("not authorised")
    }
  })

  it("leaves every other failure to be passed on unchanged", () => {
    expect(dtdcRefusalMessage("DTDC booking failed: Invalid pincode", ctx)).toBeUndefined()
    expect(dtdcRefusalMessage(undefined)).toBeUndefined()
  })

  it("reads the refusal from the reply too, not only the thrown text", () => {
    const text = dtdcRefusalText({
      message: "DTDC booking failed: Could not book",
      raw: { data: [{ success: false, reason: "NO_SERIES_AVAILABLE", message: "Could not book" }] },
    })
    expect(dtdcRefusalMessage(text, { service: "EXPRESS" })).toContain("has no AWB numbers")
  })
})
