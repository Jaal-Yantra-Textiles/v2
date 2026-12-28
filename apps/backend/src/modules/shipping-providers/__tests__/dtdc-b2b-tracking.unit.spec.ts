import {
  DTDC_B2B_EVENT_STATUS,
  DTDC_B2B_UNRECOGNISED_LABEL,
  dtdcB2bEventMeaning,
  dtdcB2bUnrecognisedLabel,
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
      "assigned_to_hub",
      "booked_at_hub",
      "cancelled",
      "not_picked_up",
      "pickup_accepted",
      "pickup_arrival",
      "pickup_awaited",
      "pickup_completed",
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

  it("the types seen on D1027739451 (picked up 26 Dec): waiting, then picked up, then in transit", () => {
    const status = (type: string) =>
      shipmentStatusFromTracking({
        current_status: normalizeDtdcB2bTracking({ events: [{ type, event_time: T0 }] }, "A1").current_status,
      })
    expect(status("pickup_awaited")).toBe("pickup_scheduled")
    expect(status("assigned_to_hub")).toBe("pickup_scheduled")
    expect(status("pickup_accepted")).toBe("pickup_scheduled")
    expect(status("pickup_completed")).toBe("picked_up")
    expect(status("booked_at_hub")).toBe("in_transit")
  })

  it("replays D1027739451 as DTDC sent it: the headline is in transit, and the shipment only moves forward", () => {
    const types = [
      "softdata_upload",
      "pickup_awaited",
      "pickup_scheduled",
      "assigned_to_hub",
      "pickup_accepted",
      "pickup_arrival",
      "pickup_completed",
      "booked_at_hub",
    ]
    const body = {
      status: "booked_at_hub",
      events: types.map((type, i) => ({
        type,
        event_time: T0 + i * HOUR,
        hub_name: i < 3 ? "BAHARAMPORE BRANCH" : "ISLAMPUR (MSD)",
        customer_update: type,
      })),
    }
    const t = normalizeDtdcB2bTracking(body, "D1027739451")
    expect(t.current_status).toBe("In Transit (At Origin Branch)")
    expect(shipmentStatusFromTracking(t)).toBe("in_transit")
    expect(t.events.map((e) => e.status)).not.toContain(DTDC_B2B_UNRECOGNISED_LABEL)
    expect(t.events[0].location).toBe("ISLAMPUR (MSD)")
    // Walking the events oldest first, the status never steps back.
    let current: any = "created"
    for (const type of types) {
      const next = shipmentStatusFromTracking({ current_status: dtdcB2bEventMeaning(type).label })
      if (next && shouldAdvanceShipmentStatus(current, next)) current = next
    }
    expect(current).toBe("in_transit")
    // A late "awaited" never pulls a picked-up parcel back to waiting.
    expect(shouldAdvanceShipmentStatus("picked_up", "pickup_scheduled")).toBe(false)
    expect(shouldAdvanceShipmentStatus("in_transit", "picked_up")).toBe(false)
  })

  it("none of them can mark a parcel out for delivery, delivered or returned", () => {
    for (const meaning of Object.values(DTDC_B2B_EVENT_STATUS)) {
      expect(["out_for_delivery", "delivered", "rto"]).not.toContain(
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

  it("an unknown type shows DTDC's own words, unless the mapping could read them; it moves nothing either way", () => {
    expect(dtdcB2bUnrecognisedLabel("Bagged for line haul")).toBe("DTDC: Bagged for line haul")
    expect(dtdcB2bUnrecognisedLabel("  ")).toBe(DTDC_B2B_UNRECOGNISED_LABEL)
    expect(dtdcB2bUnrecognisedLabel(null)).toBe(DTDC_B2B_UNRECOGNISED_LABEL)
    for (const words of ["Delivered", "Out For Delivery", "In Transit", "RTO Initiated", "Picked Up", "Shipped", "Cancelled"]) {
      const t = normalizeDtdcB2bTracking(
        { events: [{ type: "mystery_type", event_time: T0, customer_update: words }] },
        "A1"
      )
      expect(t.events[0].status).toBe(DTDC_B2B_UNRECOGNISED_LABEL)
      expect(shipmentStatusFromTracking(t)).toBeNull()
      expect(publicStatusFromTracking(t, "booked")).toBe("booked")
    }
    const t = normalizeDtdcB2bTracking(
      { events: [{ type: "bagged", event_time: T0, customer_update: "Bagged for line haul" }] },
      "A1"
    )
    expect(t.current_status).toBe("DTDC: Bagged for line haul")
    expect(shipmentStatusFromTracking(t)).toBeNull()
    expect(publicStatusFromTracking(t, "booked")).toBe("booked")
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
