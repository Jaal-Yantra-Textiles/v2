import {
  INSPECTION_RULE,
  JYT_INSPECTION_GST_BPS,
  inspectionFeePaise,
  inspectionPriceOnJob,
  inspectionToReturn,
  priceInspection,
  viewInspection,
} from "../inspection-fee"

const fee = (order: number | null) => priceInspection(order).fee

describe("the inspection fee", () => {
  it("is a share of the maker's price and the fabric together", () => {
    expect(priceInspection(14000 + 29400)).toMatchObject({ order_value: 43400, bps: 500, fee: 2170 })
    expect(priceInspection(80000 + 60000)).toMatchObject({ order_value: 140000, bps: null, fee: 6200 })
  })

  it("is 5% of the first 1,00,000 and 3% of the part above, with no drop between", () => {
    expect(priceInspection(99999.99)).toMatchObject({ fee: 5000, bps: 500 })
    expect(priceInspection(100000)).toMatchObject({ fee: 5000, bps: 500 })
    expect(priceInspection(100000.01)).toMatchObject({ fee: 5000, bps: null })
    expect(priceInspection(100001)).toMatchObject({ fee: 5000.03, bps: null })
    expect(priceInspection(500000)).toMatchObject({ fee: 17000, bps: null })
  })

  it("never goes down when the order grows", () => {
    let before = 0
    for (let rupees = 0; rupees <= 250000; rupees += 13) {
      const now = priceInspection(rupees).amount
      expect(now).toBeGreaterThanOrEqual(before)
      before = now
    }
  })

  it("is never less than 1,000 on an order", () => {
    expect(priceInspection(0)).toMatchObject({ fee: 1000, bps: null })
    expect(priceInspection(5000)).toMatchObject({ fee: 1000, bps: null })
    expect(priceInspection(19999.8)).toMatchObject({ fee: 1000, bps: null }) // 999.99
    expect(priceInspection(20000)).toMatchObject({ fee: 1000 })
    expect(fee(20000.2)).toBe(1000.01)
  })

  it("is 1,000 on a sample, whatever it costs", () => {
    expect(priceInspection(null)).toMatchObject({ order_value: null, bps: null, fee: 1000 })
  })

  it("rounds half a paisa up, never through fractions of a rupee", () => {
    // 5% of 20,001.10 is 1,000.055
    expect(fee(20001.1)).toBe(1000.06)
    // 5% of 21,350.10 is 1,067.505
    expect(fee(21350.1)).toBe(1067.51)
    expect(inspectionFeePaise(INSPECTION_RULE.low_up_to_paise + 50_00)).toEqual({ fee: 5001_50, bps: null })
  })

  it("puts GST on top, and its lines always add up to whole rupees", () => {
    expect(JYT_INSPECTION_GST_BPS).toBe(500)
    expect(priceInspection(null)).toMatchObject({ fee: 1000, gst: 50, rounding: 0, amount: 1050 })
    expect(priceInspection(123455)).toMatchObject({ fee: 5703.65, gst: 285.18, rounding: 0.17, amount: 5989 })
    for (let p = 0; p < 3000; p++) {
      const x = priceInspection((p * 7919) / 100, p % 2 ? 1800 : 500)
      expect(Number.isInteger(x.amount)).toBe(true)
      expect(Math.round(x.fee * 100) + Math.round(x.gst * 100) + Math.round(x.rounding * 100)).toBe(x.amount * 100)
      expect(Math.abs(x.rounding)).toBeLessThanOrEqual(0.5)
    }
  })
})

describe("the inspection on a job", () => {
  const job = {
    inspection_location_id: "sloc_1",
    inspection_order_value: "123455",
    inspection_bps: null,
    inspection_fee_amount: "5703.65",
    inspection_gst_amount: "285.18",
    inspection_amount: "5989",
  }

  it("reads back what was agreed, and nothing on a job without one", () => {
    expect(inspectionPriceOnJob(job)).toEqual(priceInspection(123455))
    expect(inspectionPriceOnJob({ inspection_location_id: null })).toBeNull()
    expect(viewInspection({})).toBeNull()
  })

  it("comes back whole before JYT inspected, and not after", () => {
    expect(inspectionToReturn(job)).toBe(5989)
    expect(inspectionToReturn({ ...job, inspected_at: new Date() })).toBe(0)
    expect(inspectionToReturn({})).toBe(0)
  })

  it("lists the reports only, oldest first, without who wrote them", () => {
    const seen = viewInspection({
      ...job,
      checks: [
        { id: "b", result: "passed", outcome: "inspection", created_at: "2027-01-03", decided_by: "user_1" },
        { id: "x", result: "failed", outcome: "rework", created_at: "2027-01-02" },
        { id: "a", result: "failed", outcome: "inspection", created_at: "2027-01-01", photos: ["p"], measurements: [{ what: "Chest", asked: 50, found: 52, unit: "cm" }] },
      ],
    })!
    expect(seen.reports.map((r) => r.id)).toEqual(["a", "b"])
    expect(JSON.stringify(seen)).not.toContain("user_1")
  })
})
