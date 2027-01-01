import {
  describeTransferCarrier,
  describeTransferMovement,
} from "../transfer-carrier-line"

describe("describeTransferCarrier", () => {
  it("names the carrier, the AWB, the status and the pickup", () => {
    const line = describeTransferCarrier({
      carrier_state: "booked",
      shipment: {
        carrier: "delhivery",
        awb: "1234567890",
        status: "picked_up",
        pickup_scheduled_date: "2026-08-29",
        tracking_url: "https://track.example/1",
        label_url: "https://labels.example/1.pdf",
      },
    })

    expect(line.muted).toBe(false)
    expect(line.text).toContain("Delhivery")
    expect(line.text).toContain("AWB 1234567890")
    expect(line.text).toContain("picked up")
    expect(line.awb).toBe("1234567890")
    expect(line.trackingUrl).toBe("https://track.example/1")
    expect(line.labelUrl).toBe("https://labels.example/1.pdf")
  })

  it("a parcel JYT must confirm reads as waiting, with no waybill", () => {
    const line = describeTransferCarrier({
      carrier_state: "waiting_confirm",
      shipment: { carrier: "india_post", awb: "XX1", status: "booking_pending" },
    })
    expect(line).toMatchObject({ text: "India Post: waiting for JYT to confirm", awb: null })
  })

  it("🔴 says an unreadable shipment is unreadable, not un-booked", () => {
    const line = describeTransferCarrier({
      carrier_state: "unresolved",
      shipment_id: "ship_gone",
      shipment: null,
    })

    expect(line.text).toContain("ship_gone")
    expect(line.text).not.toBe("No carrier booked")
    expect(line.muted).toBe(true)
  })

  it("states a van run plainly", () => {
    const line = describeTransferCarrier({
      carrier_state: "not_booked",
      shipment: null,
    })

    expect(line.text).toBe("No carrier booked")
    expect(line.muted).toBe(true)
  })

  it("never prints a null field as text", () => {
    // A booking that failed part-way leaves a row with empty fields. "null ·
    // AWB null" would be worse than the toast this replaces.
    const line = describeTransferCarrier({
      carrier_state: "booked",
      shipment: { carrier: null, awb: null, status: null, pickup_scheduled_date: null },
    })

    expect(line.text).not.toMatch(/null|undefined/)
    expect(line.text).toBe("Carrier")
  })

  it("treats a row with no carrier_state at all as un-booked", () => {
    // Anything served by a route that predates the hydration.
    expect(describeTransferCarrier({}).text).toBe("No carrier booked")
  })
})

describe("describeTransferMovement", () => {
  it("says nothing until something has happened", () => {
    expect(describeTransferMovement({})).toBeNull()
  })

  it("reports shipped and received separately", () => {
    const text = describeTransferMovement({
      shipped_at: "2026-08-29T00:00:00.000Z",
      received_at: "2026-08-31T00:00:00.000Z",
    })

    expect(text).toContain("shipped")
    expect(text).toContain("received")
  })
})

describe("the courier's name on admin screens", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { carrierName } = require("../carrier-name")
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { savedScanLine } = require("../saved-scan")

  it("India Post is never shown as its stored id, however it was saved", () => {
    for (const saved of ["india_post", "india post", "India Post", "indiapost", "INDIA-POST"]) expect(carrierName(saved)).toBe("India Post")
    const booked = describeTransferCarrier({ carrier_state: "booked", shipment: { carrier: "india_post", awb: "ZZ000000021IN", status: "created" } })
    expect(booked.text).toContain("India Post · AWB ZZ000000021IN")
    expect(booked.text).not.toContain("india_post")
    expect(describeTransferCarrier({ carrier_state: "waiting_confirm", shipment: { carrier: "india_post" } }).text).toBe("India Post: waiting for JYT to confirm")
    expect(describeTransferCarrier({ carrier_state: "waiting_confirm", shipment: { carrier: null } }).text).toBe("Courier: waiting for JYT to confirm")
  })
  it("known couriers get their name, a typed one stays as typed, none stays empty", () => {
    expect(carrierName("dtdc")).toBe("DTDC")
    expect(carrierName("Bluedart")).toBe("Bluedart")
    expect(carrierName(null)).toBe("")
  })
  it("a history line shows the courier's word, its own time and office", () => {
    expect(savedScanLine({ at: "2027-01-05T03:07:52.000Z", received_at: "2027-01-05T04:00:00.000Z", status: "In transit", scan: "Bag Close", location: "EXAMPLE SO" })).toEqual({
      word: "Bag Close (In transit)", when: "2027-01-05T03:07:52.000Z", place: "EXAMPLE SO",
    })
    expect(savedScanLine({ at: null, received_at: "2027-01-05T04:00:00.000Z", status: "PICKED UP", status_code: 42 })).toEqual({
      word: "PICKED UP (42)", when: "2027-01-05T04:00:00.000Z", place: null,
    })
    expect(savedScanLine({ status: "Delivered", scan: "delivered" }).word).toBe("delivered")
  })
  it("a delivery not yet confirmed says so", () => {
    const line = savedScanLine({ at: "2027-01-05T03:07:52.000Z", status: "Reported by India Post, not yet confirmed", scan: "Item Delivered", unconfirmed: true })
    expect(line.word).toBe("Item Delivered: Reported by India Post, not yet confirmed")
  })
})
