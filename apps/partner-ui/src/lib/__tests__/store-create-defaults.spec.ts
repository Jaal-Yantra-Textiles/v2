import { describe, expect, it } from "vitest"

import { defaultStoreCountry, isPickupPhone } from "../store-create-defaults"

describe("create-store defaults (#2008)", () => {
  it("starts on the partner's own country", () => {
    expect(defaultStoreCountry("IT")).toBe("it")
    expect(defaultStoreCountry(" de ")).toBe("de")
  })

  it("starts on India, never the United States, when the profile has none", () => {
    expect(defaultStoreCountry(undefined)).toBe("in")
    expect(defaultStoreCountry(null)).toBe("in")
    expect(defaultStoreCountry("")).toBe("in")
  })

  it("ignores a profile country that is not a real country", () => {
    expect(defaultStoreCountry("XX")).toBe("in")
    expect(defaultStoreCountry("India")).toBe("in")
  })

  it("accepts numbers a courier could call", () => {
    expect(isPickupPhone("+91 98765 43210")).toBe(true)
    expect(isPickupPhone("9876543210")).toBe(true)
    expect(isPickupPhone("+1 (212) 555-0100")).toBe(true)
  })

  it("refuses what is not a phone number", () => {
    expect(isPickupPhone("")).toBe(false)
    expect(isPickupPhone("12345")).toBe(false)
    expect(isPickupPhone("call me")).toBe(false)
    expect(isPickupPhone("+ - - - - - -")).toBe(false)
    expect(isPickupPhone("1 - - - - -")).toBe(false)
  })
})
