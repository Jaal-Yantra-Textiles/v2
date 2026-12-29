import { describe, expect, it } from "vitest"

import { EMPTY_PARCEL, isParcelReady, parcelBody } from "./india-post-parcel"

const offer = { first_date: "2027-03-05", today_before: "09:00", windows: ["10:00-15:00"] }
const box = { ...EMPTY_PARCEL, weight: "750", length: "30", breadth: "20", height: "5" }

describe("india post parcel", () => {
  it("is ready only when weighed and measured, on a day the postman can still come", () => {
    expect(isParcelReady(box, offer)).toBe(true)
    expect(isParcelReady({ ...box, pickupDate: "2027-03-05" }, offer)).toBe(true)
    expect(isParcelReady({ ...box, pickupDate: "2027-03-04" }, offer)).toBe(false)
    for (const side of ["weight", "length", "breadth", "height"] as const) {
      expect(isParcelReady({ ...box, [side]: "" }, offer)).toBe(false)
      expect(isParcelReady({ ...box, [side]: "0" }, offer)).toBe(false)
    }
  })

  it("asks for the first possible day unless another was chosen", () => {
    expect(parcelBody(box, offer)).toEqual({
      weight_grams: 750,
      dimensions_cm: { length: 30, breadth: 20, height: 5 },
      pickup_date: "2027-03-05",
    })
    expect(parcelBody({ ...box, pickupDate: "2027-03-09" }, offer).pickup_date).toBe("2027-03-09")
  })
})
