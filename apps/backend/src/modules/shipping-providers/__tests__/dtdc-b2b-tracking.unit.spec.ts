import {
  DTDC_B2B_EVENT_STATUS,
  DTDC_B2B_UNRECOGNISED_LABEL,
  dtdcB2bEventMeaning,
  dtdcB2bEventTime,
  normalizeDtdcB2bTracking,
  trackDtdcB2b,
} from "../dtdc-b2b-tracking"
import { createDtdcB2bStubFetch, dtdcB2bStubState, resetDtdcB2bStub } from "../dtdc-b2b-stub-fetch"
import {
  shipmentStatusFromTracking,
  shouldAdvanceShipmentStatus,
} from "../../../workflows/inventory_orders/lib/shipment-tracking"
import { publicStatusFromTracking } from "../../../lib/public-tracking"

/**
 * #3027 — DTDC B2B tracking through the booking service. Every value is made
 * up and nothing here reaches DTDC: the transport is the stub.
 */
const T0 = Date.UTC(2026, 0, 1, 10, 0, 0)
const HOUR = 60 * 60 * 1000
const opts = () => ({ api_key: "test-b2b-key", fetchImpl: createDtdcB2bStubFetch() })

beforeEach(() => resetDtdcB2bStub())

describe("the track call", () => {
  it("asks the booking host by reference number, with the B2B key in the api-key header", async () => {
    await trackDtdcB2b({ awb: "B2BSTUB000001" }, opts())
    expect(dtdcB2bStubState.trackCalls).toEqual([
      {
        url: "https://pxapi.dtdc.in/api/customer/integration/consignment/track?reference_number=B2BSTUB000001",
        apiKey: "test-b2b-key",
      },
    ])
  })

  it("is a GET with no body: it can only read", async () => {
    const seen: any[] = []
    const inner = createDtdcB2bStubFetch()
    await trackDtdcB2b(
      { provider_refs: { awb: "B2BSTUB000002" } },
      {
        api_key: "test-b2b-key",
        fetchImpl: async (input, init) => {
          seen.push({ input, init })
          return inner(input, init)
        },
      }
    )
    expect(seen).toHaveLength(1)
    expect(seen[0].init.method).toBe("GET")
    expect(seen[0].init.body).toBeUndefined()
    expect(seen[0].input).toContain("reference_number=B2BSTUB000002")
  })

  it("needs an AWB, and makes no call without one", async () => {
    await expect(trackDtdcB2b({}, opts())).rejects.toThrow("DTDC B2B tracking needs an AWB number.")
    expect(dtdcB2bStubState.trackCalls).toHaveLength(0)
  })

  it("says so when DTDC answers Not Authorized, without printing the key", async () => {
    dtdcB2bStubState.trackNotAuthorized = true
    const attempt = trackDtdcB2b({ awb: "B2BSTUB000003" }, opts())
    await expect(attempt).rejects.toThrow("DTDC B2B would not track B2BSTUB000003: not authorised.")
    await expect(attempt).rejects.toThrow("(DTDC said: Not Authorized)")
    await attempt.catch((e) => expect(String(e.message)).not.toContain("test-b2b-key"))
  })

  it("passes on any other refusal in DTDC's words", async () => {
    const fetchImpl = async () =>
      ({ ok: false, status: 500, text: async () => JSON.stringify({ message: "Service down" }) }) as any
    await expect(trackDtdcB2b({ awb: "X1" }, { api_key: "k", fetchImpl })).rejects.toThrow(
      "DTDC B2B tracking failed for X1: Service down"
    )
    const html = async () => ({ ok: false, status: 502, text: async () => "" }) as any
    await expect(trackDtdcB2b({ awb: "X1" }, { api_key: "k", fetchImpl: html })).rejects.toThrow("HTTP 502")
  })
})

describe("the event types seen live, and only those", () => {
  it("each lands on the shipment status it is meant to, through the shared mapping", () => {
    // The table says what each type may do; the shared mapping (which the
    // hourly sync and the webhooks use) must read the label the same way.
    expect(Object.keys(DTDC_B2B_EVENT_STATUS).sort()).toEqual([
      "cancelled",
      "not_picked_up",
      "pickup_arrival",
      "pickup_scheduled",
      "softdata_upload",
    ])
    for (const [type, meaning] of Object.entries(DTDC_B2B_EVENT_STATUS)) {
      expect({ type, status: shipmentStatusFromTracking({ current_status: meaning.label }) }).toEqual({
        type,
        status: meaning.moves_to,
      })
    }
  })

  it("is spelled out: booked moves nothing, the three pickup events wait at the sender, cancelled cancels", () => {
    const status = (type: string) =>
      shipmentStatusFromTracking({
        current_status: normalizeDtdcB2bTracking({ events: [{ type, event_time: T0 }] }, "A1").current_status,
      })
    expect(status("softdata_upload")).toBeNull()
    expect(status("pickup_scheduled")).toBe("pickup_scheduled")
    // The courier at the door is not the parcel in the van.
    expect(status("pickup_arrival")).toBe("pickup_scheduled")
    expect(status("not_picked_up")).toBe("pickup_scheduled")
    expect(status("cancelled")).toBe("cancelled")
  })

  it("none of them can mark a parcel as moving or delivered", () => {
    for (const meaning of Object.values(DTDC_B2B_EVENT_STATUS)) {
      expect(["picked_up", "in_transit", "out_for_delivery", "delivered", "rto"]).not.toContain(
        shipmentStatusFromTracking({ current_status: meaning.label })
      )
    }
  })

  it("an unknown type changes nothing, even when its name reads like a status", () => {
    for (const type of ["delivered", "out_for_delivery", "in_transit", "rto_delivered", "picked_up", "", null, 42]) {
      const meaning = dtdcB2bEventMeaning(type)
      expect(meaning).toEqual({ label: DTDC_B2B_UNRECOGNISED_LABEL, scan_type: "unknown", moves_to: null })
      const t = normalizeDtdcB2bTracking({ status: type, events: [{ type, event_time: T0 }] }, "A1")
      expect(t.current_status).toBe(DTDC_B2B_UNRECOGNISED_LABEL)
      // Neither the hourly sync nor the public tracking page moves on it.
      expect(shipmentStatusFromTracking(t)).toBeNull()
      expect(shouldAdvanceShipmentStatus("pickup_scheduled", shipmentStatusFromTracking(t))).toBe(false)
      expect(publicStatusFromTracking(t, "booked")).toBe("booked")
    }
  })

  it("reads a type in any case or spacing, and ignores an inherited name", () => {
    expect(dtdcB2bEventMeaning("PICKUP_SCHEDULED").moves_to).toBe("pickup_scheduled")
    expect(dtdcB2bEventMeaning(" Not Picked-Up ").label).toBe("Not Picked Up")
    expect(dtdcB2bEventMeaning("constructor").label).toBe(DTDC_B2B_UNRECOGNISED_LABEL)
    expect(dtdcB2bEventMeaning("toString").moves_to).toBeNull()
  })
})

describe("normalizeDtdcB2bTracking", () => {
  it("lists events newest first, with times read from milliseconds, and the newest as the headline", () => {
    const t = normalizeDtdcB2bTracking(
      {
        reference_number: "B2BSTUB000001",
        status: "not_picked_up",
        events: [
          { type: "softdata_upload", event_time: T0 },
          { type: "not_picked_up", event_time: T0 + 5 * HOUR, location: "Stub Hub" },
          { type: "pickup_scheduled", event_time: T0 + HOUR },
          { type: "pickup_arrival", event_time: String(T0 + 4 * HOUR) },
        ],
      },
      "B2BSTUB000001"
    )
    expect(t).toMatchObject({ carrier: "dtdc", awb: "B2BSTUB000001", current_status: "Not Picked Up" })
    expect(t.events).toEqual([
      { timestamp: "2026-01-01T15:00:00.000Z", status: "Not Picked Up", location: "Stub Hub", scan_type: "pickup_scheduled" },
      { timestamp: "2026-01-01T14:00:00.000Z", status: "Courier Arrived For Pickup", location: "", scan_type: "pickup_scheduled" },
      { timestamp: "2026-01-01T11:00:00.000Z", status: "Pickup Scheduled", location: "", scan_type: "pickup_scheduled" },
      { timestamp: "2026-01-01T10:00:00.000Z", status: "Booked", location: "", scan_type: "created" },
    ])
    expect(shipmentStatusFromTracking(t)).toBe("pickup_scheduled")
  })

  it("a cancelled parcel only cancels a shipment that has not moved", () => {
    const t = normalizeDtdcB2bTracking(
      { events: [{ type: "softdata_upload", event_time: T0 }, { type: "cancelled", event_time: T0 + HOUR }] },
      "A1"
    )
    expect(t.current_status).toBe("Cancelled")
    const next = shipmentStatusFromTracking(t)
    expect(next).toBe("cancelled")
    expect(shouldAdvanceShipmentStatus("created", next)).toBe(true)
    expect(shouldAdvanceShipmentStatus("in_transit", next)).toBe(false)
  })

  it("an unfamiliar newest event hides nothing older, and still moves nothing", () => {
    const t = normalizeDtdcB2bTracking(
      { events: [{ type: "pickup_scheduled", event_time: T0 }, { type: "bagged_at_hub", event_time: T0 + HOUR }] },
      "A1"
    )
    expect(t.events.map((e) => e.status)).toEqual([DTDC_B2B_UNRECOGNISED_LABEL, "Pickup Scheduled"])
    expect(t.current_status).toBe(DTDC_B2B_UNRECOGNISED_LABEL)
    expect(shipmentStatusFromTracking(t)).toBeNull()
    // What DTDC actually sent is kept, so the mapping can be widened from it.
    expect(t.raw.events[1].type).toBe("bagged_at_hub")
  })

  it("finds the block under data too, as an object or a one-row list", () => {
    const block = { status: "pickup_scheduled", events: [{ type: "pickup_scheduled", event_time: T0 }] }
    for (const body of [block, { data: block }, { data: [block] }]) {
      expect(normalizeDtdcB2bTracking(body, "A1").current_status).toBe("Pickup Scheduled")
    }
  })

  it("with no events, reads the reply's own status when it is a known type; else Unknown", () => {
    expect(normalizeDtdcB2bTracking({ status: "cancelled", events: [] }, "A1").current_status).toBe("Cancelled")
    expect(normalizeDtdcB2bTracking({ status: "OK" }, "A1")).toMatchObject({ current_status: "Unknown", events: [] })
    expect(normalizeDtdcB2bTracking({}, "A1")).toMatchObject({ awb: "A1", current_status: "Unknown", events: [] })
    expect(normalizeDtdcB2bTracking(null, "A1").current_status).toBe("Unknown")
    expect(shipmentStatusFromTracking(normalizeDtdcB2bTracking({}, "A1"))).toBeNull()
  })

  it("reads event times: milliseconds, digits, seconds, ISO; anything else is blank and sorts last", () => {
    expect(dtdcB2bEventTime(T0).iso).toBe("2026-01-01T10:00:00.000Z")
    expect(dtdcB2bEventTime(String(T0)).iso).toBe("2026-01-01T10:00:00.000Z")
    expect(dtdcB2bEventTime(T0 / 1000).iso).toBe("2026-01-01T10:00:00.000Z")
    expect(dtdcB2bEventTime("2026-01-01T10:00:00Z").iso).toBe("2026-01-01T10:00:00.000Z")
    expect(dtdcB2bEventTime(undefined).iso).toBe("")
    expect(dtdcB2bEventTime("soon").iso).toBe("")
    const t = normalizeDtdcB2bTracking(
      { events: [{ type: "cancelled" }, { type: "pickup_scheduled", event_time: T0 }] },
      "A1"
    )
    expect(t.current_status).toBe("Pickup Scheduled")
    expect(t.events[1]).toMatchObject({ status: "Cancelled", timestamp: "" })
  })
})
