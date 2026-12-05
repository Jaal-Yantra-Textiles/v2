import {
  INDIA_POST_UAT_RANGE,
  barcodeAt,
  buildS10Barcode,
  isValidS10Barcode,
  parseBarcodeRange,
  s10CheckDigit,
} from "../barcode"
import {
  ArticleInput,
  IndiaPostApiError,
  IndiaPostClient,
  bookableOffices,
  buildArticle,
  describeFailure,
  istLabelDateTime,
  normalizeTariff,
  normalizeTracking,
  normalizeWebhookEvent,
  redact,
  summariseBooking,
  tariffRequest,
  validateArticle,
  volumetricWeightGrams,
} from "../client"

describe("S10 barcodes", () => {
  it("reproduces India Post's own sample label barcode EY000027272IN", () => {
    expect(s10CheckDigit("00002727")).toBe(2)
    expect(buildS10Barcode("EY", 2727)).toBe("EY000027272IN")
    expect(isValidS10Barcode("EY000027272IN")).toBe(true)
    expect(isValidS10Barcode("EY000027273IN")).toBe(false)
  })

  it("maps remainder 10 → 0 and 11 → 5", () => {
    // sum ≡ 1 (mod 11) → 11-1 = 10 → 0 ; sum ≡ 0 → 11 → 5
    const findSerial = (want: number) => {
      for (let n = 0; n < 100000; n++) {
        const d = String(n).padStart(8, "0")
        const sum = [8, 6, 4, 2, 3, 5, 9, 7].reduce((a, w, i) => a + w * Number(d[i]), 0)
        if (sum % 11 === want) return d
      }
      throw new Error("none")
    }
    expect(s10CheckDigit(findSerial(1))).toBe(0)
    expect(s10CheckDigit(findSerial(0))).toBe(5)
  })

  it("parses the UAT range and hands out barcodes inside it", () => {
    expect(INDIA_POST_UAT_RANGE).toEqual({ prefix: "ET", first: 21433001, last: 21434000, country: "IN" })
    expect(barcodeAt(INDIA_POST_UAT_RANGE, 0)).toBe("ET214330016IN")
    expect(isValidS10Barcode(barcodeAt(INDIA_POST_UAT_RANGE, 999))).toBe(true)
    expect(() => barcodeAt(INDIA_POST_UAT_RANGE, 1000)).toThrow(/exhausted/)
    expect(() => parseBarcodeRange("ET21433001XIN", "EU21434000XIN")).toThrow()
  })
})

describe("tariff requests", () => {
  const base = { weight_grams: 750, source_pincode: "176215", destination_pincode: "110001" }

  it("Speed Post uses upper-case INS and POD", () => {
    const r = tariffRequest({ ...base, product: "SP", length_cm: 30, width_cm: 20, height_cm: 10, insurance_value: 1000, proof_of_delivery: true })
    expect(r.path).toBe("/v1/speed-post/tariffs")
    expect(r.query).toMatchObject({ "product-code": "SP", INS: "1000", POD: "YES", length: "30" })
    expect(r.query).not.toHaveProperty("ins")
  })

  it("Business Parcel uses lower-case ins", () => {
    const r = tariffRequest({ ...base, product: "BP" })
    expect(r.path).toBe("/v1/business-parcel-tariff/calculate")
    expect(r.query).toMatchObject({ ins: "0" })
    expect(r.query).not.toHaveProperty("INS")
  })

  it("24/48 DOC need office ids and send REG/OTP/ACK", () => {
    expect(() => tariffRequest({ ...base, product: "24_SPEEDPOST_DOC" })).toThrow(/office_id/)
    const r = tariffRequest({ ...base, product: "48_SPEEDPOST_DOC", source_office_id: "15360005", destination_office_id: "24350001" })
    expect(r.path).toBe("/v1/ddd-ndd-tariff/calculate")
    expect(r.query).toMatchObject({ "source-office-id": "15360005", REG: "FALSE", OTP: "FALSE", ACK: "FALSE" })
  })

  it("PARSPL carries COD", () => {
    const r = tariffRequest({ ...base, product: "24_SPP_PARSPL", source_office_id: "29350001", destination_office_id: "21840011", cod_value: 1000 })
    expect(r.path).toBe("/v1/parspl-tariff/calculate")
    expect(r.query).toMatchObject({ COD: "TRUE", CODVALUE: "1000" })
  })

  it("refuses fractional grams", () => {
    expect(() => tariffRequest({ ...base, product: "SP", weight_grams: 750.5 })).toThrow(/whole grams/)
  })

  it("normalises the real UAT Speed Post answer (2026-12-04)", () => {
    const t = normalizeTariff({
      success: true, product_code: "SP_INLAND_PARCEL", article_type: "SP", weight: 750,
      chargeable_weight: 1200, base_tariff: 110, vas_charges: 0,
      vas_details: { INSVAL: 0, PODVAL: 0, REGVAL: 0, OTPVAL: 0, ACKVAL: 0, CODVAL: 0 },
      cgst: 10, sgst: 10, total_tax: 20, final_amount: 130, currency: "INR",
      delivery_type: "Inter-city", distance_km: "ZM",
    })
    expect(t).toMatchObject({ product_code: "SP_INLAND_PARCEL", chargeable_weight_grams: 1200, final_amount: 130, total_tax: 20 })
    expect(volumetricWeightGrams(30, 20, 10)).toBe(1200)
  })

  it("throws on success:false", () => {
    expect(() => normalizeTariff({ success: false, message: "Invalid pincode" })).toThrow(/Invalid pincode/)
  })

  it("reads the plain-string error shape (real UAT 422, 2026-12-04)", () => {
    expect(
      describeFailure({ success: false, error: "24 Speed Post Document booking not available at source pincode 176215" })
    ).toBe("24 Speed Post Document booking not available at source pincode 176215")
  })
})

describe("offices", () => {
  it("only delivery offices that are not BPO are bookable (real 176215 rows)", () => {
    const rows: any[] = [
      { office_name: "Dari SO", office_id: "18660084", office_type_code: "SPO", delivery_office_flag: false },
      { office_name: "Dharamsala HO", office_id: "18360004", office_type_code: "HPO", delivery_office_flag: false },
      { office_name: "IDC DHARAMSALA", office_id: "18840004", office_type_code: "IDC", delivery_office_flag: true },
      { office_name: "Some BO", office_id: "18999999", office_type_code: "BPO", delivery_office_flag: true },
    ]
    expect(bookableOffices(rows).map((o) => o.office_id)).toEqual(["18840004"])
  })
})

const party = {
  name: "Jaal Yantra Textiles",
  line1: "Dharamshala Main Road",
  city: "DHARAMSHALA",
  state: "HIMACHAL PRADESH",
  pincode: "176215",
  mobile: "9234567890",
}
const ARTICLE: ArticleInput = {
  bulk_customer_id: "3000064781",
  contract_id: "41585456",
  barcode: "ET214330016IN",
  article_type: "SP_INLAND_PARCEL",
  mode: "DROPOFF",
  office_id: "18840004",
  weight_grams: 750,
  length_cm: 30,
  breadth_cm: 20,
  height_cm: 10,
  sender: party,
  receiver: { ...party, name: "Receiver", city: "CENTRAL DELHI", state: "DELHI", pincode: "110001" },
}

describe("booking payload", () => {
  it("sends every key of the doc's sample article (77)", () => {
    const a = buildArticle(ARTICLE)
    expect(Object.keys(a)).toHaveLength(77)
    expect(a).toMatchObject({
      pickup_or_dropoff: "DROPOFF",
      pickup_dropoff_office_id: 18840004,
      physical_weight: 750,
      drop_off_pincode: "176215",
      pickup_address_flag: "",
      otp: "FALSE",
      length: "30",
    })
  })

  it("forces OTP TRUE for 24_SPP_PARSPL and fills COD", () => {
    const a = buildArticle({ ...ARTICLE, article_type: "24_SPP_PARSPL", cod_value: 1000 })
    expect(a).toMatchObject({ otp: "TRUE", codr_cod: "COD", value_for_codr_cod: "1000" })
  })

  it("pickup fills the pickup block and sets the flag", () => {
    const a = buildArticle({
      ...ARTICLE,
      mode: "PICKUP",
      pickup: { ...party, schedule_date: "2026-12-05", schedule_slot: "10:00-13:00" },
    })
    expect(a).toMatchObject({ pickup_address_flag: "TRUE", pickup_schedule_slot: "10:00-13:00", pickup_city: "DHARAMSHALA", drop_off_pincode: "" })
  })

  it("validates the doc's rules before a barcode is spent", () => {
    expect(validateArticle(ARTICLE)).toEqual([])
    const bad = validateArticle({
      ...ARTICLE,
      office_id: "1884",
      weight_grams: 40000,
      receiver: { ...ARTICLE.receiver, pincode: "11000", mobile: "1234567890" },
      mode: "PICKUP",
    })
    expect(bad).toEqual(
      expect.arrayContaining([
        "Physical weight must be a whole number between 1 and 35000 grams",
        "Pickup Officeid must be exactly 8 digits",
        "Receiver pincode must be exactly 6 digits",
        "Receiver mobile number must be 10 digits starting with 6, 7, 8 or 9",
        "Pickup address, date and slot are required when pickup_or_dropoff is PICKUP",
      ])
    )
    expect(
      validateArticle({
        ...ARTICLE,
        mode: "PICKUP",
        pickup: { ...party, schedule_date: "2026-12-05", schedule_slot: "10-13" as any },
      })
    ).toContain("Pickup schedule slot must be one of 10:00-13:00, 13:00-16:00")
    expect(
      validateArticle({ ...ARTICLE, article_type: "SP_INLAND_DOC", height_cm: 5 })
    ).toContain("Speed Post under 500 g must be 1–42 × 1–29 × 1–2 cm")
  })

  it("does not trust top-level success: the doc's mixed answer is NOT all booked", () => {
    const r = summariseBooking({
      success: true,
      batch_id: "batch_3000064781_1756664817431",
      valid_articles: [{ barcode_no: "EB468827991IN", calculated_tariff: 17 }],
      error_articles: [{ barcode_no: "EB468790992IN", errors: ["Dropoff pincode must be exactly 6 digits"] }],
      summary: { success_count: 1, error_count: 1 },
    })
    expect(r.all_booked).toBe(false)
    expect(r.outcomes).toEqual([
      { barcode: "EB468827991IN", ok: true, tariff: 17, errors: [] },
      { barcode: "EB468790992IN", ok: false, tariff: null, errors: ["Dropoff pincode must be exactly 6 digits"] },
    ])
  })
})

describe("tracking + webhook", () => {
  it("normalises bulk tracking rows with IST times", () => {
    const rows = normalizeTracking({
      success: true,
      data: [
        {
          booking_details: { article_number: "ET214330016IN" },
          tracking_details: [{ date: "05-12-2026", time: "10:15:00", office: "IDC DHARAMSALA", event: "Item Booked", remarks: "" }],
          del_status: { del_status: "In transit" },
        },
      ],
    })
    expect(rows[0]).toMatchObject({ barcode: "ET214330016IN", status: "In transit" })
    expect(rows[0].events[0].occurred_at).toBe("2026-12-05T04:45:00.000Z")
  })

  it("normalises a webhook push", () => {
    const e = normalizeWebhookEvent({
      article_number: "ET214330016IN",
      event_date: "2026-12-05",
      event_time: "18:30:00",
      event_code: "BAG_CLOSE",
      event_description: "Bag closed",
      event_office_name: "IDC DHARAMSALA",
      non_delivery_reason: "",
    })
    expect(e).toMatchObject({ barcode: "ET214330016IN", event_code: "BAG_CLOSE", occurred_at: "2026-12-05T13:00:00.000Z", non_delivery_reason: null })
  })

  it("formats the label booking time in IST", () => {
    expect(istLabelDateTime(new Date("2026-12-04T09:37:48Z"))).toBe("04-12-2026 15:07:48")
  })
})

describe("client", () => {
  const ok = (body: any, contentType = "application/json") => ({
    ok: true,
    status: 200,
    headers: { get: () => contentType },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    arrayBuffer: async () => new TextEncoder().encode(String(body)).buffer,
  })
  const LOGIN = { success: true, data: { access_token: "t".repeat(200), expires_in: 900 } }

  it("logs in once and reuses the token until a minute before expiry", async () => {
    let clock = 0
    const urls: string[] = []
    const client = new IndiaPostClient({
      username: "u",
      password: "p",
      now: () => clock,
      fetchImpl: async (url) => {
        urls.push(url)
        return url.includes("/access/login") ? ok(LOGIN) : (ok({ success: true, data: [] }) as any)
      },
    })
    await client.pincodeSearch("176215")
    await client.pincodeSearch("110001")
    clock = 841_000 // past 900-60 s
    await client.pincodeSearch("400001")
    expect(urls.filter((u) => u.includes("/access/login"))).toHaveLength(2)
  })

  it("re-logs in once on a 401", async () => {
    let calls = 0
    let logins = 0
    const client = new IndiaPostClient({
      username: "u",
      password: "p",
      fetchImpl: async (url) => {
        if (url.includes("/access/login")) {
          logins++
          return ok(LOGIN) as any
        }
        calls++
        if (calls === 1) {
          return { ok: false, status: 401, headers: { get: () => "application/json" }, text: async () => "{}", arrayBuffer: async () => new ArrayBuffer(0) }
        }
        return ok({ success: true, data: [] }) as any
      },
    })
    await client.pincodeSearch("176215")
    expect(logins).toBe(2)
    expect(calls).toBe(2)
  })

  it("surfaces 'Invalid user credentials' and never logs the password", async () => {
    const records: any[] = []
    const client = new IndiaPostClient({
      username: "u",
      password: "s3cret",
      onCall: (r) => records.push(r),
      fetchImpl: async () => ({
        ok: false,
        status: 400,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify({ success: false, error: { message: "Invalid user credentials" } }),
        arrayBuffer: async () => new ArrayBuffer(0),
      }),
    })
    await expect(client.login()).rejects.toThrow(IndiaPostApiError)
    await expect(client.login()).rejects.toThrow(/Invalid user credentials/)
    expect(JSON.stringify(records)).not.toContain("s3cret")
    expect(redact({ password: "abc", nested: { access_token: "xyz" } })).toEqual({
      password: "<redacted 3 chars>",
      nested: { access_token: "<redacted 3 chars>" },
    })
  })

  it("books via /process-articles without /v1 and wraps articles", async () => {
    let seen: { url: string; body: any } | null = null
    const client = new IndiaPostClient({
      username: "u",
      password: "p",
      fetchImpl: async (url, init) => {
        if (url.includes("/access/login")) return ok(LOGIN) as any
        seen = { url, body: JSON.parse(init.body) }
        return ok({ success: true, valid_articles: [{ barcode_no: ARTICLE.barcode, calculated_tariff: 130 }], error_articles: [] }) as any
      },
    })
    const r = await client.bookArticles("3000064781", [ARTICLE])
    expect(seen!.url).toBe("https://test.cept.gov.in/beextcustomer/process-articles/3000064781")
    expect(seen!.body.articles).toHaveLength(1)
    expect(r.all_booked).toBe(true)
  })

  it("returns label PDF bytes, and refuses a JSON answer to a label call", async () => {
    const mk = (body: string, ct: string) =>
      new IndiaPostClient({
        username: "u",
        password: "p",
        fetchImpl: async (url) => (url.includes("/access/login") ? (ok(LOGIN) as any) : (ok(body, ct) as any)),
      })
    const pdf = await mk("%PDF-1.4 fake", "application/pdf").createDomesticLabel({
      customer_id: 1, barcode_no: "ET214330016IN", destination_pin: "110001", booking_datetime: "04-12-2026 15:07:48",
    })
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF")
    await expect(
      mk(JSON.stringify({ success: false, message: "bad label" }), "application/json").createDomesticLabel({
        customer_id: 1, barcode_no: "x", destination_pin: "110001", booking_datetime: "x",
      })
    ).rejects.toThrow(/bad label/)
  })
})
