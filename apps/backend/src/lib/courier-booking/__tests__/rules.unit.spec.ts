import {
  allowancePaise,
  decideCostBearer,
  indiaTime,
  partnerCourierBooking,
  readParcel,
  readPickupDate,
  staffCourierBooking,
  type CourierBookingRow,
  type PickupRules,
} from "../rules"

const rules: PickupRules = { today_before: "09:00", windows: [] }
// 08:59 and 09:00 on 4 March 2027 in India.
const BEFORE = new Date("2027-03-04T03:29:59Z")
const AFTER = new Date("2027-03-04T03:30:00Z")

describe("limits", () => {
  it("is Rs 1,000 a parcel and what is left of Rs 3,000 a day", () => {
    expect(allowancePaise(0)).toBe(100_000)
    expect(allowancePaise(200_000)).toBe(100_000)
    expect(allowancePaise(250_050)).toBe(49_950)
    expect(allowancePaise(300_000)).toBe(0)
    expect(allowancePaise(400_000)).toBe(0)
  })

  it("counts a day in India time", () => {
    expect(indiaTime(new Date("2027-03-03T18:29:59Z"))).toEqual({ day: "2027-03-03", time: "23:59" })
    expect(indiaTime(new Date("2027-03-03T18:30:00Z")).day).toBe("2027-03-04")
  })
})

describe("pickup", () => {
  it("closes today at 09:00 in India, and refuses past or unreal days", () => {
    expect(readPickupDate("2027-03-04", rules, BEFORE)).toBe("2027-03-04")
    expect(() => readPickupDate("2027-03-04", rules, AFTER)).toThrow(/before 09:00/)
    expect(readPickupDate("2027-03-05", rules, AFTER)).toBe("2027-03-05")
    expect(() => readPickupDate("2027-03-03", rules, BEFORE)).toThrow(/passed/)
    for (const d of ["2027-02-30", "tomorrow", "2027-3-5"]) {
      expect(() => readPickupDate(d, rules, BEFORE)).toThrow(/real pickup date/)
    }
  })

  it("takes the first possible day when nobody chose one", () => {
    expect(readPickupDate(undefined, rules, BEFORE)).toBe("2027-03-04")
    expect(readPickupDate("", rules, AFTER)).toBe("2027-03-05")
    expect(readPickupDate(null, { ...rules, today_before: null }, AFTER)).toBe("2027-03-04")
    // Late evening in UTC is already the next day in India.
    expect(readPickupDate(null, rules, new Date("2027-12-31T20:00:00Z"))).toBe("2028-01-01")
  })
})

describe("parcel", () => {
  const dimensionsCm = { length: 30, breadth: 20, height: 5 }
  it("never guesses a weight or a side", () => {
    expect(readParcel({ weightGrams: 750, dimensionsCm })).toEqual({ weightGrams: 750, box: dimensionsCm })
    expect(() => readParcel({ dimensionsCm })).toThrow(/weight/)
    expect(() => readParcel({ weightGrams: 0, dimensionsCm })).toThrow(/weight/)
    expect(() => readParcel({ weightGrams: -5, dimensionsCm })).toThrow(/weight/)
    expect(() => readParcel({ weightGrams: 750 })).toThrow(/length, breadth, height/)
    expect(() => readParcel({ weightGrams: 750, dimensionsCm: { ...dimensionsCm, height: NaN } })).toThrow(/height/)
  })
})

describe("who pays", () => {
  const order = { kind: "inventory_order" as const, buyer_partner_id: null, to_jyt: false, asked_by: "p1" }
  const hop = { kind: "goods_transfer" as const, to_jyt: false, producer_partner_id: null, design_owner_partner_id: null, asked_by: "p1" }
  it("JYT for goods coming to JYT or a JYT order", () => {
    expect(decideCostBearer({ ...order, buyer_partner_id: "p2", to_jyt: true }).bearer).toBe("jyt")
    expect(decideCostBearer(order).bearer).toBe("jyt")
    expect(decideCostBearer(hop).bearer).toBe("jyt")
  })
  it("the partner for their own order, job or design", () => {
    expect(decideCostBearer({ ...order, buyer_partner_id: "p1" }).bearer).toBe("partner")
    expect(decideCostBearer({ ...hop, producer_partner_id: "p1" }).bearer).toBe("partner")
    expect(decideCostBearer({ ...hop, design_owner_partner_id: "p1" }).bearer).toBe("partner")
  })
  it("staff say when the records do not", () => {
    expect(decideCostBearer({ ...order, buyer_partner_id: "p2" }).bearer).toBeNull()
    expect(decideCostBearer({ ...order, buyer_partner_id: "p2", asked_by: null }).bearer).toBeNull()
    expect(decideCostBearer({ ...hop, producer_partner_id: "p2" }).bearer).toBeNull()
    expect(decideCostBearer({ ...hop, design_owner_partner_id: "p2" }).bearer).toBeNull()
    expect(decideCostBearer({ ...hop, design_owner_partner_id: undefined }).bearer).toBeNull()
  })
})

describe("what people read", () => {
  const row = (o: Partial<CourierBookingRow>) =>
    ({
      id: "cbk_1",
      pickup_date: "2027-03-05",
      max_total_paise: 100_000,
      price_paise: 32_250,
      cost_bearer: "partner",
      booking_ref: "REF-9",
      article_number: "XX000000001IN",
      error: "bot broke",
      partner_id: "p1",
      ...o,
    }) as CourierBookingRow

  it("a partner sees one waiting state and none of the detail until JYT confirms", () => {
    for (const status of ["queued", "booking", "awaiting_confirmation", "unclear", "not_booked"] as const) {
      const seen = partnerCourierBooking(row({ status }))
      expect(seen).toEqual({ state: "waiting_confirm", pickup_date: "2027-03-05", charged_to_you: null })
    }
    expect(partnerCourierBooking(row({ status: "confirmed" }))).toMatchObject({ state: "confirmed", charged_to_you: 322.5 })
    expect(partnerCourierBooking(row({ status: "confirmed", cost_bearer: "jyt" }))!.charged_to_you).toBeNull()
    expect(partnerCourierBooking(undefined)).toBeNull()
  })

  it("staff never read a waiting parcel as booked or paid", () => {
    for (const status of ["queued", "booking", "awaiting_confirmation", "unclear"] as const) {
      const seen = staffCourierBooking(row({ status }))!
      expect(seen.label).toBe("Waiting for JYT to confirm")
      expect(`${seen.label} ${seen.line}`).not.toMatch(/\b(booked|paid)\b/i)
    }
    expect(staffCourierBooking(row({ status: "booking" }))).toMatchObject({ can_confirm: false, can_cancel: false })
    expect(staffCourierBooking(row({ status: "unclear" }))).toMatchObject({ can_confirm: true, can_cancel: true })
  })
})
