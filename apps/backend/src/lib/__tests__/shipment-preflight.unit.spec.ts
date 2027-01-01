import { assertShipmentBookable, indianMobile, shipmentPreflightProblems } from "../shipment-preflight"

const meera = {
  phone: "+91 98765 43210",
  address_1: "Example House, A-101",
  city: "Mumbai",
  postal_code: "400001",
  country_code: "in",
}

describe("indianMobile", () => {
  it("accepts the prefixes Delhivery documents and returns 10 digits", () => {
    for (const p of ["9876543210", "+919876543210", "+91 98765 43210", "91-9876543210", "09876543210"]) {
      expect(indianMobile(p)).toBe("9876543210")
    }
  })
  it("refuses empty, short and landline-looking numbers", () => {
    for (const p of ["", null, "12345", "0123456789", "+1 415 555 0100"]) expect(indianMobile(p as any)).toBeNull()
  })
})

describe("shipment preflight", () => {
  it("passes a complete Indian address", () => {
    expect(shipmentPreflightProblems({ carrier: "delhivery", to: meera, weight_grams: 300 })).toEqual([])
  })
  it("names the missing buyer phone, as on order #5026", () => {
    expect(() => assertShipmentBookable({ carrier: "delhivery", to: { ...meera, phone: "" } })).toThrow(
      "Can't book Delhivery yet: the buyer's phone number is missing. Fix it on the order's shipping address, then try again."
    )
  })
  it("lists every problem at once", () => {
    const p = shipmentPreflightProblems({ carrier: "dtdc", to: { ...meera, phone: "123", postal_code: "4000" }, weight_grams: 0 })
    expect(p).toEqual([
      'the buyer\'s phone number "123" is not a valid Indian mobile number',
      'the PIN code "4000" is not 6 digits',
      "the parcel weight is missing",
    ])
  })
  it("only asks an international address for a phone and a postcode", () => {
    expect(
      shipmentPreflightProblems({ carrier: "shiprocket", to: { phone: "+44 20 7946 0958", address_1: "1 High St", city: "London", postal_code: "SW1A 1AA", country_code: "gb" } })
    ).toEqual([])
  })
})

describe("parcelFromMetadata", () => {
  it("keeps only positive numbers the partner entered", () => {
    const { parcelFromMetadata } = require("../shipment-preflight")
    expect(parcelFromMetadata({ parcel: { weight_grams: 420, length_cm: "30", width_cm: 0, height_cm: "" } })).toEqual({ weight_grams: 420, length_cm: 30 })
    expect(parcelFromMetadata(null)).toEqual({})
    expect(parcelFromMetadata({ parcel: "heavy" })).toEqual({})
  })
})

describe("parcel units", () => {
  const { parcelProblems } = require("../shipment-preflight")
  it("the swatch envelope (2026-12-15): refuses the kg weight, keeps the real 0.5 cm depth", () => {
    expect(parcelProblems({ weight_grams: 0.035, length_cm: 31, width_cm: 15, height_cm: 0.5 })).toEqual([
      'the parcel weight "0.035 g" is too small: weight is in grams (for 0.035 kg enter 35)',
    ])
  })
  it("refuses sides only when every side looks like metres", () => {
    expect(parcelProblems({ weight_grams: 35, length_cm: 0.31, width_cm: 0.15, height_cm: 0.5 })).toEqual([
      'the box length "0.31 cm" is too small: sides are in centimetres (for 0.31 m enter 31)',
      'the box width "0.15 cm" is too small: sides are in centimetres (for 0.15 m enter 15)',
      'the box height "0.5 cm" is too small: sides are in centimetres (for 0.5 m enter 50)',
    ])
  })
  it("lets real values and blanks through", () => {
    expect(parcelProblems({ weight_grams: 350, length_cm: 30, width_cm: 25, height_cm: 1 })).toEqual([])
    expect(parcelProblems({ weight_grams: "", length_cm: 0 })).toEqual([])
    expect(parcelProblems(undefined)).toEqual([])
  })
  it("points a parcel-only problem at the Parcel section, not the address", () => {
    expect(() => assertShipmentBookable({ carrier: "delhivery", to: meera, parcel: { weight_grams: 0.035 } })).toThrow(
      'Can\'t book Delhivery yet: the parcel weight "0.035 g" is too small: weight is in grams (for 0.035 kg enter 35). Fix it in the Parcel section, then try again.'
    )
  })
})
