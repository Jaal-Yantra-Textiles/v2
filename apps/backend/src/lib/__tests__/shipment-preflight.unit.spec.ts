import { assertShipmentBookable, indianMobile, shipmentPreflightProblems } from "../shipment-preflight"

const richa = {
  phone: "+91 98336 66473",
  address_1: "Nirman Residency, B-705",
  city: "Mumbai",
  postal_code: "400093",
  country_code: "in",
}

describe("indianMobile", () => {
  it("accepts the prefixes Delhivery documents and returns 10 digits", () => {
    for (const p of ["9833666473", "+919833666473", "+91 98336 66473", "91-9833666473", "09833666473"]) {
      expect(indianMobile(p)).toBe("9833666473")
    }
  })
  it("refuses empty, short and landline-looking numbers", () => {
    for (const p of ["", null, "12345", "0123456789", "+1 415 555 0100"]) expect(indianMobile(p as any)).toBeNull()
  })
})

describe("shipment preflight", () => {
  it("passes a complete Indian address", () => {
    expect(shipmentPreflightProblems({ carrier: "delhivery", to: richa, weight_grams: 300 })).toEqual([])
  })
  it("names the missing buyer phone, as on order #189", () => {
    expect(() => assertShipmentBookable({ carrier: "delhivery", to: { ...richa, phone: "" } })).toThrow(
      "Can't book Delhivery yet: the buyer's phone number is missing. Fix it on the order's shipping address, then try again."
    )
  })
  it("lists every problem at once", () => {
    const p = shipmentPreflightProblems({ carrier: "dtdc", to: { ...richa, phone: "123", postal_code: "4000" }, weight_grams: 0 })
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
  it("refuses a weight typed in kilograms and sides typed in metres, and says what to enter", () => {
    expect(parcelProblems({ weight_grams: 0.035, length_cm: 0.5, width_cm: 30, height_cm: 0.5 })).toEqual([
      'the parcel weight "0.035 g" is too small: weight is in grams (for 0.035 kg enter 35)',
      'the box length "0.5 cm" is too small: sides are in centimetres (for 0.5 m enter 50)',
      'the box height "0.5 cm" is too small: sides are in centimetres (for 0.5 m enter 50)',
    ])
  })
  it("lets real values and blanks through", () => {
    expect(parcelProblems({ weight_grams: 350, length_cm: 30, width_cm: 25, height_cm: 1 })).toEqual([])
    expect(parcelProblems({ weight_grams: "", length_cm: 0 })).toEqual([])
    expect(parcelProblems(undefined)).toEqual([])
  })
  it("points a parcel-only problem at the Parcel section, not the address", () => {
    expect(() => assertShipmentBookable({ carrier: "delhivery", to: richa, parcel: { weight_grams: 0.035 } })).toThrow(
      'Can\'t book Delhivery yet: the parcel weight "0.035 g" is too small: weight is in grams (for 0.035 kg enter 35). Fix it in the Parcel section, then try again.'
    )
  })
})
