import { dtdcEventScanType, relabelDtdcTracking } from "../dtdc-scan-type"

describe("dtdcEventScanType — DTDC retail scans", () => {
  it("a parcel still at the sender is never picked up (Kamala #5024: 'Not Picked' 23–26 Dec)", () => {
    expect(dtdcEventScanType("", "Not Picked")).toBe("pickup_scheduled")
    expect(dtdcEventScanType("PCAW", "Pickup Awaited")).toBe("pickup_scheduled")
    expect(dtdcEventScanType("", "Pickup Rescheduled")).toBe("pickup_scheduled")
    expect(dtdcEventScanType("", "Pickup Requested")).toBe("pickup_scheduled")
    expect(dtdcEventScanType("", "Pickup Failed")).toBe("pickup_scheduled")
  })

  it("a failed delivery attempt is never delivered", () => {
    expect(dtdcEventScanType("", "Not Delivered")).toBe("in_transit")
    expect(dtdcEventScanType("", "Undelivered - Door locked")).toBe("in_transit")
    expect(dtdcEventScanType("", "Non Delivery")).toBe("in_transit")
    expect(dtdcEventScanType("", "Delivery Attempted")).toBe("in_transit")
  })

  it("keeps the real signals", () => {
    expect(dtdcEventScanType("DLD", "")).toBe("delivered")
    expect(dtdcEventScanType("", "Delivered")).toBe("delivered")
    expect(dtdcEventScanType("", "Picked Up")).toBe("picked_up")
    expect(dtdcEventScanType("SPL", "Softdata Upload")).toBe("created")
    expect(dtdcEventScanType("", "Booked")).toBe("created")
    expect(dtdcEventScanType("", "Out for delivery")).toBe("shipped")
    expect(dtdcEventScanType("", "In transit")).toBe("in_transit")
    expect(dtdcEventScanType("", "Returned to origin")).toBe("rto")
    expect(dtdcEventScanType("", "RTO Delivered")).toBe("rto")
  })

  it("re-labels a tracking result's events, keeping DTDC's own text", () => {
    const out = relabelDtdcTracking({
      carrier: "dtdc",
      awb: "7D138870718",
      current_status: "Not Picked",
      events: [
        { timestamp: "26122026 1800", status: "Not Picked", location: "ISLAMPUR", scan_type: "picked_up" },
        { timestamp: "21122026 1000", status: "Softdata Upload", location: "ISLAMPUR", scan_type: "created" },
      ],
      raw: {
        trackDetails: [
          { strAction: "Softdata Upload", strActionDate: "21122026", strActionTime: "1000", strCode: "SPL" },
          { strAction: "Not Picked", strActionDate: "26122026", strActionTime: "1800", strCode: "NPU" },
        ],
      },
    } as any)
    expect(out.events.map((e: any) => [e.status, e.scan_type])).toEqual([
      ["Not Picked", "pickup_scheduled"],
      ["Softdata Upload", "created"],
    ])
  })
})
