import { describe, expect, it } from "vitest"

import { EMPTY_PARCEL, parcelFields, readParcel } from "./packed-parcel"

describe("the packed parcel a maker types", () => {
  it("is kilos on the screen and grams when sent, both ways", () => {
    const sent = readParcel({ weight: "1.5", length: "30", breadth: "20", height: "10" })
    expect(sent).toEqual({ weight_grams: 1500, length: 30, breadth: 20, height: 10 })
    expect(readParcel(parcelFields(sent as any))).toEqual(sent)
  })
  it("is optional, but whole", () => {
    expect(readParcel(EMPTY_PARCEL)).toBeNull()
    expect(readParcel({ ...EMPTY_PARCEL, weight: "1" })).toBe("partial")
    expect(readParcel({ weight: "0", length: "1", breadth: "1", height: "1" })).toBe("partial")
  })
})
