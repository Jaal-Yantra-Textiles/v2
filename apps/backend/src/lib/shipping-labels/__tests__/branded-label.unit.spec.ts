import { PDFDocument } from "pdf-lib"

import {
  barcodeSpecFor,
  brandedLabelInputFromShipment,
  labelSafe,
  maskPhone,
  renderBrandedLabelPdf,
} from "../branded-label"

const base = {
  carrier: "dtdc",
  awb: "7D138870716",
  order_ref: "#5024",
  to: {
    name: "Priya Sharma",
    phone: "+91 98765 43210",
    address_1: "12 MG Road",
    address_2: "Near the temple",
    city: "Bengaluru",
    state: "Karnataka",
    pincode: "560001",
    country: "IN",
  },
  from: { name: "Loomcraft Fabric Studio", address_1: "Plot 4", city: "Dharamshala", state: "HP", pincode: "176215" },
  weight_grams: 1500,
  dimensions_cm: { length: 40, width: 30, height: 10 },
  payment_mode: "prepaid" as const,
  items: [{ name: "Kala cotton quilt", quantity: 1 }],
  tracking_url: "https://jaalyantra.com/track/7D138870716",
}

describe("barcode map per courier", () => {
  it("maps India's domestic couriers to Code 128", () => {
    for (const c of ["dtdc", "DTDC", "delhivery", "bluedart", "shiprocket", "india_post", "indiapost"]) {
      expect(barcodeSpecFor(c)?.bcid).toBe("code128")
    }
  })

  it("refuses international express (they need their own customs/routing label)", () => {
    for (const c of ["dhl", "fedex", "ups", "auspost", "shipglobal", "", null, undefined]) {
      expect(barcodeSpecFor(c as any)).toBeNull()
    }
  })
})

describe("text the PDF font can draw", () => {
  it("swaps the rupee and drops scripts the standard font cannot encode", () => {
    expect(labelSafe("COD ₹1,200")).toBe("COD Rs.1,200")
    expect(labelSafe("प्रिया Sharma")).toBe("Sharma")
    expect(labelSafe("“Quilt” – large")).toBe('"Quilt" - large')
  })

  it("masks the phone to its last 4 digits", () => {
    expect(maskPhone("+91 98765 43210")).toBe("XXXXXX3210")
    expect(maskPhone("")).toBe("")
  })
})

describe("renderBrandedLabelPdf", () => {
  it("draws a one-page 4x6 inch PDF", async () => {
    const bytes = await renderBrandedLabelPdf(base)
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBe(1)
    const { width, height } = doc.getPage(0).getSize()
    expect([width, height]).toEqual([288, 432])
    expect(doc.getTitle()).toBe("DTDC 7D138870716")
  })

  it("does not throw on a Hindi name, a rupee COD and a routing code", async () => {
    const bytes = await renderBrandedLabelPdf({
      ...base,
      carrier: "bluedart",
      awb: "69012345678",
      routing_code: "BLR/KRM",
      payment_mode: "cod",
      cod_amount: 2499,
      to: { ...base.to, name: "प्रिया शर्मा", address_1: "₹ Lane" },
    })
    expect(bytes.length).toBeGreaterThan(1000)
  })

  it("refuses an unmapped courier and a missing AWB", async () => {
    await expect(renderBrandedLabelPdf({ ...base, carrier: "fedex" })).rejects.toThrow(/courier's own label/)
    await expect(renderBrandedLabelPdf({ ...base, awb: " " })).rejects.toThrow(/without an AWB/)
  })
})

describe("brandedLabelInputFromShipment", () => {
  it("prints the real courier behind Shiprocket and Blue Dart's area code", () => {
    const input = brandedLabelInputFromShipment({
      carrier: "shiprocket",
      orderRef: "#90",
      shipment: { to: base.to, items: [{ name: "Shawl", quantity: 2 }], payment_mode: "prepaid" },
      result: { awb: "1234", provider_refs: { courier_name: "Xpressbees", destination_area: "BLR" } },
    })
    expect(input.courier_name).toBe("Xpressbees")
    expect(input.routing_code).toBe("BLR")
    expect(input.items).toEqual([{ name: "Shawl", quantity: 2 }])
  })
})
