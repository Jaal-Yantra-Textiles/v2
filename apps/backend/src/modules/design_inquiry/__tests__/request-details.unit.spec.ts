import { fabricNeed } from "../../../lib/request-fabric"
import { fullOrderFacets } from "../lib/sample"
import { givenMeasurements, sizesProblem, withDesignSizes, withSizeText } from "../lib/request-details"

describe("what a price request says about sizes", () => {
  const design = [
    { label: "S", measurements: { chest: 96 }, unit: "cm" as const },
    { label: "M", measurements: null, unit: null },
  ]

  it("none is fine; given, they add up and are there once", () => {
    expect(sizesProblem(null, 60)).toBeNull()
    expect(sizesProblem([], 60)).toBeNull()
    expect(sizesProblem([{ label: "S", pieces: 20 }, { label: "M", pieces: 40 }], 60)).toBeNull()
    expect(sizesProblem([{ label: "S", pieces: 20 }], 60)).toMatch(/add up to 20/)
    expect(sizesProblem([{ label: "S", pieces: 1 }, { label: " s", pieces: 1 }], 2)).toMatch(/twice/)
  })

  it("empty and zero are not given, never a measurement of 0", () => {
    expect(givenMeasurements({ chest: 0, length: "", shoulder: "0", sleeve: null })).toBeNull()
    expect(givenMeasurements({ chest: 96, length: 0, shoulder: "18 in" })).toEqual({ chest: 96, shoulder: "18 in" })
    expect(givenMeasurements([1, 2])).toBeNull()
  })

  it("takes the design's word for a size, and refuses one it does not have", () => {
    expect(withDesignSizes([{ label: "s", pieces: 2, measurements: { chest: 1 } }], design)).toEqual([
      { label: "S", pieces: 2, measurements: { chest: 96 }, unit: "cm" },
    ])
    expect(() => withDesignSizes([{ label: "XL", pieces: 2 }], design)).toThrow(/Add the size XL/)
  })

  it("the full order has its own sizes; a sample's say nothing about them", () => {
    const base = { technique: "stitching", quantity: 1, sizes: [{ label: "M", pieces: 1 }], size: "M 1" }
    expect(fullOrderFacets({ ...base, full_sizes: [{ label: "S", pieces: 20 }, { label: "M", pieces: 40 }] }, 60)).toMatchObject({
      quantity: 60, size: "S 20, M 40", full_sizes: null,
    })
    expect(fullOrderFacets(base, 60)).toMatchObject({ quantity: 60, sizes: null, size: null })
    // Asked before there were sizes: the words stay.
    expect(fullOrderFacets({ technique: "stitching", quantity: 1, size: "Free size" }, 60)).toMatchObject({ size: "Free size" })
    expect(withSizeText({ technique: "x", quantity: 1, size: "Free size", sizes: null })).toMatchObject({ size: "Free size" })
  })
})

describe("is the fabric there", () => {
  it("says how much is missing, and does not guess", () => {
    expect(fabricNeed(1.75, 1, 12, true)).toEqual({ metres: 1.75, state: "in_stock", missing: 0 })
    expect(fabricNeed(1.75, 60, 12, true)).toEqual({ metres: 105, state: "woven_to_order", missing: 93 })
    // Exactly enough, with decimals that do not add up in binary.
    expect(fabricNeed(0.1, 3, 0.3, true).state).toBe("in_stock")
    for (const [each, pieces, known] of [[null, 5, true], [0, 5, true], [1.5, 0, true], [1.5, 5, false]] as const) {
      expect(fabricNeed(each, pieces, 100, known).state).toBe("unknown")
    }
  })
})
