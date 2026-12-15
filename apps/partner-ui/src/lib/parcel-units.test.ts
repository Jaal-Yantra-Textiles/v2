import { describe, expect, it } from "vitest"

import { isSmallFlatParcel, parcelUnitIssues } from "./parcel-units"

describe("parcelUnitIssues", () => {
  it("the swatch envelope (2026-12-15): flags the kg weight, keeps the real 0.5 cm depth", () => {
    expect(parcelUnitIssues({ weight_grams: 0.035, length_cm: 31, width_cm: 15, height_cm: 0.5 })).toEqual({
      weight_grams: {
        message: "Weight is in grams. 0.035 g is too light for a parcel: for 0.035 kg enter 35.",
        suggestion: 35,
        suggestionLabel: "Use 35 g",
      },
    })
  })

  it("flags sides only when every side looks like metres, naming each side", () => {
    const issues = parcelUnitIssues({ weight_grams: 35, length_cm: 0.31, width_cm: 0.15, height_cm: 0.5 })
    expect(Object.keys(issues)).toEqual(["length_cm", "width_cm", "height_cm"])
    expect(issues.length_cm?.suggestion).toBe(31)
    expect(issues.height_cm?.message).toBe("Height is in centimetres. 0.5 cm is too small: for 0.5 m enter 50.")
  })

  it("lets real parcels and blanks through", () => {
    expect(parcelUnitIssues({ weight_grams: 350, length_cm: 30, width_cm: 25, height_cm: 1 })).toEqual({})
    expect(parcelUnitIssues({ weight_grams: NaN, length_cm: undefined, width_cm: "" as any, height_cm: 0 })).toEqual({})
    expect(parcelUnitIssues(undefined)).toEqual({})
  })
})

describe("isSmallFlatParcel", () => {
  it("the swatch envelope is small and flat", () => {
    expect(isSmallFlatParcel({ weight_grams: 35, length_cm: 31, width_cm: 15, height_cm: 0.5 })).toBe(true)
  })
  it("not while the weight is still in kg, nor for a real box, nor without sides", () => {
    expect(isSmallFlatParcel({ weight_grams: 0.035, length_cm: 31, width_cm: 15, height_cm: 0.5 })).toBe(false)
    expect(isSmallFlatParcel({ weight_grams: 420, length_cm: 25, width_cm: 20, height_cm: 4 })).toBe(false)
    expect(isSmallFlatParcel({ weight_grams: 900, length_cm: 31, width_cm: 15, height_cm: 0.5 })).toBe(false)
    expect(isSmallFlatParcel({ weight_grams: 35 })).toBe(false)
  })
})
