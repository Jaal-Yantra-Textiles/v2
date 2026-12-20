import {
  dtdcLiveServiceWire,
  dtdcLiveWireFetch,
  withLiveServiceWire,
} from "../dtdc-live-service-wire"
import { dtdcServiceRefusalMessage } from "../shipment-lane"

/** All values made up. Nothing here reaches DTDC. */
describe("dtdcLiveServiceWire", () => {
  it("spells Ground Express with a space, however it arrives", () => {
    for (const v of ["GROUND_EXPRESS", "GROUND EXPRESS", "ground-express", " Ground_Express "]) {
      expect(dtdcLiveServiceWire(v)).toBe("GROUND EXPRESS")
    }
  })

  it("leaves every other service, and non-strings, alone", () => {
    for (const v of ["PRIORITY", "B2C SMART EXPRESS", "B2C GROUND ECONOMY", "", undefined, null, 7]) {
      expect(dtdcLiveServiceWire(v)).toBe(v)
    }
  })

  it("rewrites each consignment without touching anything else", () => {
    const body = {
      consignments: [
        { service_type_id: "GROUND_EXPRESS", weight: "12", customer_code: "TEST" },
        { service_type_id: "PRIORITY", weight: "1" },
      ],
    }
    expect(withLiveServiceWire(body)).toEqual({
      consignments: [
        { service_type_id: "GROUND EXPRESS", weight: "12", customer_code: "TEST" },
        { service_type_id: "PRIORITY", weight: "1" },
      ],
    })
    // The caller's object is not mutated.
    expect(body.consignments[0].service_type_id).toBe("GROUND_EXPRESS")
    expect(withLiveServiceWire({ AWBNo: ["X"] })).toEqual({ AWBNo: ["X"] })
  })
})

describe("dtdcLiveWireFetch", () => {
  const recorder = () => {
    const calls: { url: string; body: any }[] = []
    const inner = async (url: string, init?: Record<string, any>) => {
      calls.push({ url, body: init?.body })
      return { ok: true }
    }
    return { calls, inner }
  }

  it("rewrites the service on the booking call only", async () => {
    const { calls, inner } = recorder()
    const send = dtdcLiveWireFetch(inner)
    const body = JSON.stringify({ consignments: [{ service_type_id: "GROUND_EXPRESS" }] })
    await send("https://dtdc.invalid/api/customer/integration/consignment/softdata", { method: "POST", body })
    await send("https://dtdc.invalid/api/customer/integration/consignment/cancel", { method: "POST", body })
    expect(JSON.parse(calls[0].body).consignments[0].service_type_id).toBe("GROUND EXPRESS")
    expect(calls[1].body).toBe(body)
  })

  it("passes a body it cannot read straight through", async () => {
    const { calls, inner } = recorder()
    await dtdcLiveWireFetch(inner)("https://dtdc.invalid/consignment/softdata", { body: "not json" })
    expect(calls[0].body).toBe("not json")
  })
})

describe("dtdcServiceRefusalMessage", () => {
  const said = "DTDC booking failed: SERVICE TYPE 'GROUND_EXPRESS' NOT APPLICABLE FOR THIS PINCODE PAIR"

  it("says what happened, that nothing was booked, and that no other service was used", () => {
    const msg = dtdcServiceRefusalMessage(said, { from_pincode: "176215", to_pincode: "110001" })!
    expect(msg).toContain("DTDC refused its GROUND EXPRESS service between 176215 and 110001")
    expect(msg).toContain("nothing was booked")
    expect(msg).toContain("It was not moved to another service.")
    expect(msg).toContain("(DTDC said: SERVICE TYPE 'GROUND_EXPRESS' NOT APPLICABLE FOR THIS PINCODE PAIR)")
  })

  it("works without the pincodes", () => {
    expect(dtdcServiceRefusalMessage(said)).toContain("between these two pincodes")
  })

  it("leaves every other failure to be passed on unchanged", () => {
    expect(dtdcServiceRefusalMessage("DTDC booking failed: Invalid pincode")).toBeUndefined()
    expect(dtdcServiceRefusalMessage(undefined)).toBeUndefined()
  })
})
