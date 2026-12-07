import { carrierSupportsPickup } from "../lib/manual-carriers"

describe("carrierSupportsPickup", () => {
  it("is false only where a pickup booking would fail", () => {
    expect(carrierSupportsPickup("shiprocket")).toBe(true)
    expect(carrierSupportsPickup("Delhivery")).toBe(true)
    expect(carrierSupportsPickup("dtdc")).toBe(false)
    expect(carrierSupportsPickup("india_post")).toBe(false)
  })

  it("keeps the old behaviour for an unknown or missing carrier", () => {
    expect(carrierSupportsPickup("bluedart")).toBe(true)
    expect(carrierSupportsPickup(null)).toBe(true)
  })
})
