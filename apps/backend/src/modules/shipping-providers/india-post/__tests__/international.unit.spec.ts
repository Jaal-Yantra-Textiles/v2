import { isValidS10Barcode } from "../barcode"
import { IndiaPostClient } from "../client"
import { describeFailure } from "../errors"
import {
  InternationalBookingInput,
  buildInternationalBooking,
  customsDocumentForm,
  ddmmyyyy,
  euDutyBody,
  internationalTariffBody,
  normalizeEuDuty,
  normalizeInternationalBooking,
  normalizeInternationalTariff,
  normalizeIssuedBarcode,
  normalizeUsDuty,
  usDutyBody,
  validateInternationalBooking,
} from "../international"

// Real UAT answers, 2026-12-04, from the whitelisted Oracle box.
const TARIFF_LETTER = {
  statusCode: 200,
  data: {
    success: true, productCode: "FGN_LETTER", productName: "International Registered Letter", countryCode: "US", weight: 50,
    basicTariff: { basePrice: 76, amsCharge: 24, salCharge: 0, totalBasicPrice: 100 },
    vasCharges: { registration: 150, insurance: 216, adviceOfDelivery: 20, total: 386 },
    taxCalculation: { igst: 87, totalGst: 87, gstType: "IGST" },
    totalBeforeTax: 486, totalAmount: 573,
  },
}
const TARIFF_BAD_PRODUCT = {
  success: false, message: "Validation failed",
  errors: [{ type: "field", value: "NOPE", msg: "productType must be one of: FGN_LETTER, FGN_SMALLPACKETS, FGN_PRINTEDPAPERS, FGN_BULKBAG, FGN_AIR_PARCEL, FGN_SP_DOCUMENT, FGN_SP_MERCHANDISE, INTL_APP_EPACKET", path: "productType", location: "body" }],
}
const BOOKING_OK = {
  status_code: 201, success: true, message: "resource created successfully",
  data: { Article: { article_number: "EY020007643IN", pbe_no: 5003232, status_cd: "BK", base_tariff: 5475, cgst: 493, sgst: 493, total_tariff: 6461, export_duty_inr: 0 } },
}
const BOOKING_US_NO_UNDERTAKING = {
  status_code: 400, message: "Bad Request", success: false,
  error: { code: "400", message: "US export undertaking document is not enclosed. Please complete the documentation before booking." },
}
const DOC_MISSING_FIELDS = {
  status_code: 422, message: "Validation Error", success: false,
  error: { code: "422", message: "validation error", field_errors: [
    { field: "issue_expiry_date", value: "2026-12-04", message: "issue_expiry_date does not match the 02-01-2006 format" },
  ] },
}

describe("international tariff", () => {
  it("builds the curl's body from typed input", () => {
    expect(internationalTariffBody({ product: "FGN_LETTER", weight_grams: 50, country_code: "us", source_pincode: "110001", registration: true, insurance_value: 1000, advice_of_delivery: true })).toEqual({
      productType: "FGN_LETTER", weight: 50, countryCode: "US", registration: true, insurance: true, insAmount: 1000, adviceOfDelivery: true, modeOfTransmission: "AMS", sourcePincode: "110001",
    })
  })

  it("normalises the real answer", () => {
    expect(normalizeInternationalTariff(TARIFF_LETTER)).toMatchObject({ product_code: "FGN_LETTER", basic: 100, vas: 386, gst: 87, gst_type: "IGST", before_tax: 486, total: 573 })
  })

  it("surfaces the server's product list on a bad product", () => {
    expect(() => normalizeInternationalTariff(TARIFF_BAD_PRODUCT)).toThrow(/FGN_SP_MERCHANDISE, INTL_APP_EPACKET/)
  })
})

describe("issued barcodes", () => {
  it("label/create issues an S10 article number", () => {
    const b = normalizeIssuedBarcode({ status_code: 201, success: true, data: { base64Image: "iVBOR", barcode: "LP950707520IN" } })
    expect(b.barcode).toBe("LP950707520IN")
    // India Post's own issued numbers pass our S10 check — the algorithm is theirs.
    expect(isValidS10Barcode("LP950707520IN")).toBe(true)
    expect(isValidS10Barcode("EY020007643IN")).toBe(true)
  })
})

describe("customs document", () => {
  it("sends the file as `document` and dates as DD-MM-YYYY", async () => {
    const { form, summary } = customsDocumentForm({
      article_number: "EY020007643IN", document_type: "INVOICE", document_number: "INV-1",
      issue_expiry_date: new Date("2026-12-04T10:00:00Z"), issuer: "Jaal Yantra Textiles",
      file: { name: "inv.pdf", content: new TextEncoder().encode("%PDF-1.4") },
      uploaded_by: "10256468", ip_address: "130.61.141.163",
    })
    expect(form.get("document")).toBeInstanceOf(Blob)
    expect(form.get("file")).toBeNull()
    expect(form.get("issue_expiry_date")).toBe("04-12-2026")
    expect(summary.document).toBe("inv.pdf (8 bytes)")
    expect(ddmmyyyy(new Date("2026-01-09T00:00:00Z"))).toBe("09-01-2026")
  })

  it("reads the 422 field_errors shape", () => {
    expect(describeFailure(DOC_MISSING_FIELDS)).toContain("issue_expiry_date does not match the 02-01-2006 format")
  })
})

const BOOKING: InternationalBookingInput = {
  article_number: "EY020007643IN", product: "FGN_SP_MERCHANDISE",
  bulk_customer_id: 3000064781, child_customer_id: 3000064781, contract_id: 41585456,
  origin_pincode: 176215, booking_office_id: 18840004, booking_office_name: "IDC DHARAMSALA",
  destination: { code: "gb", name: "United Kingdom" },
  sender: { name: "Jaal Yantra Textiles", line1: "Dharamshala Main Road", city: "DHARAMSHALA", state: "HP", mobile: "9234567890", pincode: 176215 },
  receiver: { name: "UAT Receiver", line1: "10 Downing St", city: "London", state: "England", mobile: "+44 20 7946 0000", zipcode: "SW1A 2AA" },
  weight_grams: 800, length_cm: 30, breadth_cm: 25, height_cm: 5, declared_value: 12000,
  items: [{ hs_code: "62142010", description: "Handwoven wool shawl", quantity: 1, value_inr: 12000, weight_grams: 800, invoice_number: "INV-1", invoice_date: "04-12-2026" }],
  created_by: "10256468", ip_address: "130.61.141.163", reference: "JYT-UAT-1",
}

describe("international booking", () => {
  it("fills the sample payload shape", () => {
    const b = buildInternationalBooking(BOOKING) as any
    expect(b).toMatchObject({
      destination_ccode: "GB", receiver_country_code: "GB", mail_type_cd: "FGN_SP_MERCHANDISE",
      article_number: "EY020007643IN", volumetric_weight: 750, charged_weight: 800, subpiece_count: 1,
      receiver_mobile_no: 442079460000,
    })
    // Invoice and FOB both in INR, so invoice ≥ FOB holds (UAT refused USD invoice vs INR FOB).
    expect(b.sub_pieces[0]).toMatchObject({ hs_cd: "62142010", article_number: "EY020007643IN", sp_invoice_value_total: 12000, sp_asbl_fob_value: 12000, sp_asbl_value_inr: 12000, sp_inv_currency_cd: "INR" })
    expect(b.sub_pieces[0]).not.toHaveProperty("htsus_code")
  })

  it("US needs a 10-digit HTSUS code per item", () => {
    expect(validateInternationalBooking(BOOKING)).toEqual([])
    const us = { ...BOOKING, destination: { code: "US", name: "United States" } }
    expect(validateInternationalBooking(us)).toEqual(["sub_pieces[0].htsus_code is required for US shipments (10 digits)"])
    expect(validateInternationalBooking({ ...us, items: [{ ...BOOKING.items[0], htsus_code: "6214200000" }] })).toEqual([])
  })

  it("normalises a booked article and the US-undertaking refusal", () => {
    expect(normalizeInternationalBooking(BOOKING_OK)).toMatchObject({ article_number: "EY020007643IN", status: "BK", base_tariff: 5475, gst: 986, total: 6461 })
    expect(() => normalizeInternationalBooking(BOOKING_US_NO_UNDERTAKING)).toThrow(/US export undertaking document is not enclosed/)
  })
})

describe("duty quotes", () => {
  const Q = {
    destination_code: "US", weight_grams: 800, length_cm: 30, breadth_cm: 25, height_cm: 5, declared_value_inr: 12000,
    items: [{ hs_code: "62142010", description: "Handwoven wool shawl", quantity: 1, weight_grams: 800, value_inr: 12000 }],
    sender: { name: "Jaal Yantra Textiles", line1: "Dharamshala Main Road", city: "DHARAMSHALA", state: "HIMACHAL PRADESH", pincode: 176215 },
    receiver: { name: "UAT", line1: "14317 Bayes Ave", city: "Lakewood", state: "OH", zipcode: "44107" },
  }

  it("US body uses sp_asbl_value_inr; EU body uses sp_invoice_value_inr and is_ioss", () => {
    expect(usDutyBody(Q).sub_pieces[0]).toMatchObject({ hs_code: "62142010", sp_asbl_value_inr: 12000 })
    expect(usDutyBody(Q).countryList).toEqual(["US"])
    const eu = euDutyBody({ ...Q, destination_code: "de", ioss: true, product: "FGN_SP_MERCHANDISE" })
    expect(eu).toMatchObject({ destination_ccode: "DE", is_ioss: true, ioss_provider: "indiapost", mail_type_cd: "FGN_SP_MERCHANDISE", countryList: [] })
    expect(euDutyBody({ ...Q, destination_code: "DE", ioss: false })).not.toHaveProperty("ioss_provider")
    expect(eu.sub_pieces[0]).toMatchObject({ sp_invoice_value_inr: 12000 })
  })

  it("normalises the real US answer (shawl ₹12,000 → ₹2,003.21)", () => {
    expect(normalizeUsDuty({ status_code: 200, success: true, data: { export_duty_inr: 2003.21 } })).toMatchObject({ ddp: true, duty_inr: 2003.21 })
  })

  it("normalises the real EU IOSS answer", () => {
    const q = normalizeEuDuty({
      status_code: 201, success: true,
      data: {
        inr: { ed_duties: 307.38, ed_taxes: 0, ed_fees: 204.92, ed_surcharge: 102.459236, export_duty_inr: 614.7592 },
        dest_currency: { llc_currency: "EUR", llc_charges: 6 },
      },
    })
    expect(q).toMatchObject({ ddp: true, duty_inr: 614.7592, destination_currency: { code: "EUR", total: 6 } })
    expect(q.breakdown_inr).toEqual({ duties: 307.38, taxes: 0, fees: 204.92, surcharge: 102.459236 })
  })

  it("non-IOSS EU answers 200 with no success flag → ddp:false, not an error", () => {
    const q = normalizeEuDuty({ ddp_ddu: "ddu", message: "DDP is not supported for destination DE with Non-IOSS shipments; will be booked as DAP (DDU)" })
    expect(q).toMatchObject({ ddp: false, duty_inr: null })
    expect(q.message).toMatch(/DAP \(DDU\)/)
  })
})

describe("client international calls", () => {
  const LOGIN = { success: true, data: { access_token: "t".repeat(200), expires_in: 900 } }
  const reply = (status: number, body: any) => ({
    ok: status < 300, status, headers: { get: () => "application/json" },
    text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0),
  })

  it("a 400 booking refusal reaches the caller with India Post's reason, not 'Bad Request'", async () => {
    const client = new IndiaPostClient({
      username: "u", password: "p",
      fetchImpl: async (url) => (url.includes("/access/login") ? reply(200, LOGIN) : reply(400, BOOKING_US_NO_UNDERTAKING)) as any,
    })
    await expect(client.bookInternational({ ...BOOKING, destination: { code: "US", name: "United States" } }))
      .rejects.toThrow("US export undertaking document is not enclosed. Please complete the documentation before booking.")
  })

  it("posts the document as multipart to /v1/crm/document", async () => {
    let seen: any
    const client = new IndiaPostClient({
      username: "u", password: "p",
      fetchImpl: async (url, init) => {
        if (url.includes("/access/login")) return reply(200, LOGIN) as any
        seen = { url, body: init.body }
        return reply(201, { status_code: 201, success: true, data: { tid: 1063 } }) as any
      },
    })
    const r = await client.uploadCustomsDocument({
      article_number: "EY020007643IN", document_type: "INVOICE", document_number: "INV-1", issue_expiry_date: new Date(),
      issuer: "JYT", file: { name: "inv.pdf", content: new Uint8Array([37, 80, 68, 70]) }, uploaded_by: "1", ip_address: "1.1.1.1",
    })
    expect(seen.url).toMatch(/\/v1\/crm\/document$/)
    expect(seen.body).toBeInstanceOf(FormData)
    expect(r.tid).toBe(1063)
  })
})
