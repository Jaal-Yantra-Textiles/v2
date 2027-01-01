import { describe, expect, it } from "vitest"

import { carrierLabel } from "./carrier-label"
import { parcelNumber, parcelWord, type Say } from "./design-plan"
import { type PortalParcel, parcelLine } from "./parcel-line"
import { savedScanLine } from "./saved-scan"

const say: Say = (key) => key.split(".").pop()!
const box = (over: Partial<PortalParcel> = {}): PortalParcel => ({
  state: "sent", carrier_name: "India Post", tracking_number: "ZZ000000021IN", tracking_link: "https://example.test/track/ZZ000000021IN",
  tracking_available: true, by_hand: false, own_courier: false, problem: null, ...over,
})

describe("one line about a parcel", () => {
  it("says courier, number and link, and where it is", () => {
    expect(parcelLine(box({ state: "on_the_way" }), say)).toEqual({
      number: { text: "India Post ZZ000000021IN", href: "https://example.test/track/ZZ000000021IN" },
      where: "on_the_way",
    })
  })
  it("a parcel India Post has not scanned does not read Sent", () => {
    const line = parcelLine(box({ tracking_available: false }), say)!
    expect(line.where).toBe("noTracking")
    expect(line.number?.text).toBe("India Post ZZ000000021IN")
  })
  it("a parcel JYT is still booking does not read Not sent yet", () => {
    const line = parcelLine(box({ state: "not_sent", tracking_number: null, tracking_link: null, tracking_available: false, problem: "waiting_for_courier" }), say)!
    expect(line).toEqual({ number: null, where: "waitingForJyt" })
  })
  it("once received or lost it says only that", () => {
    expect(parcelLine(box({ state: "received", tracking_available: false, problem: "waiting_for_courier" }), say)!.where).toBe("received")
    expect(parcelLine(box({ state: "lost", tracking_available: false }), say)!.where).toBe("lost")
  })
  it("by hand or the maker's own courier has no tracking to wait for", () => {
    expect(parcelLine(box({ own_courier: true, tracking_available: false, carrier_name: "Example Couriers" }), say)!.where).toBe("sent")
    expect(parcelLine(box({ by_hand: true, tracking_available: false, tracking_number: null, carrier_name: null }), say)).toEqual({ number: null, where: "sent" })
  })
  it("never links to anything but https, and says nothing about no parcel", () => {
    expect(parcelLine(box({ tracking_link: "javascript:alert(1)" }), say)!.number?.href).toBeNull()
    expect(parcelLine(box({ tracking_link: "http://example.test/x" }), say)!.number?.href).toBeNull()
    expect(parcelLine(null, say)).toBeNull()
    expect(parcelWord(null, say)).toBeNull()
    expect(parcelNumber(null)).toBeNull()
  })
})

describe("India Post by name", () => {
  it("is never shown as its stored id", () => {
    expect(carrierLabel("india_post")).toBe("India Post")
    expect(carrierLabel("india post")).toBe("India Post")
  })
})

describe("a saved history line", () => {
  it("shows India Post's own word, its own time and the office", () => {
    expect(savedScanLine({ at: "2027-01-05T03:07:52.000Z", received_at: "2027-01-05T04:00:00.000Z", status: "In transit", scan: "Bag Close", location: "EXAMPLE SO" })).toEqual({
      word: "Bag Close (In transit)", when: "2027-01-05T03:07:52.000Z", place: "EXAMPLE SO",
    })
  })
  it("keeps the old single line for other couriers", () => {
    expect(savedScanLine({ at: null, received_at: "2027-01-05T04:00:00.000Z", status: "PICKED UP" })).toEqual({ word: "PICKED UP", when: "2027-01-05T04:00:00.000Z", place: null })
    expect(savedScanLine(null)).toEqual({ word: "—", when: null, place: null })
  })
  it("a delivery not yet confirmed says so", () => {
    expect(savedScanLine({ status: "Reported by India Post, not yet confirmed", scan: "Item Delivered", unconfirmed: true }).word).toBe(
      "Item Delivered: Reported by India Post, not yet confirmed"
    )
  })
})
