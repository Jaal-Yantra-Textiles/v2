import { describe, expect, it } from "vitest"

import { parcelUnitIssue } from "./parcel-units"

describe("parcelUnitIssue", () => {
  it("flags a weight typed in kilograms and offers grams", () => {
    expect(parcelUnitIssue("weight_grams", 0.035)).toEqual({
      message: "Weight is in grams. 0.035 g is too light for a parcel: for 0.035 kg enter 35.",
      suggestion: 35,
      suggestionLabel: "Use 35 g",
    })
  })

  it("flags a side typed in metres and offers centimetres", () => {
    expect(parcelUnitIssue("length_cm", 0.5)?.suggestion).toBe(50)
    expect(parcelUnitIssue("height_cm", 0.25)?.suggestionLabel).toBe("Use 25 cm")
  })

  it("lets real values and blanks through", () => {
    for (const v of [350, 1, 30, NaN, undefined, "", 0]) {
      expect(parcelUnitIssue("weight_grams", v)).toBeNull()
      expect(parcelUnitIssue("width_cm", v)).toBeNull()
    }
  })
})
