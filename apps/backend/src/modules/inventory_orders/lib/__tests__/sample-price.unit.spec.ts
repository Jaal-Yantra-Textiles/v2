import { ESTIMATE_RUN_SOURCE } from "../../../../workflows/design-inquiries/estimate-job-constants"
import { estimatePieceShare, runPayableOffer } from "../../../../workflows/production-runs/lib/run-payable"
import { makerOwedOnJob, makerPayoutHold } from "../purchase-bill-job"
import { priceJytMaterial } from "../jyt-material"
import {
  SAMPLE_PRICE_RULE as rule,
  jobPiecesAmount,
  patternCost,
  patternRefusal,
  priceSampleJob,
  ruleOnRequest,
  samplePriceOnJob,
  samplePriceRule,
} from "../sample-price"

const price = (over = {}) => priceSampleJob({ rule, making: 400, fabric_used: 1200, pattern: 1000, gst_bps: 500, ...over })

describe("what a sample costs", () => {
  it("gives the maker their price, 10% of fabric and work, and all of the pattern; JYT 10% of the work", () => {
    expect(price()).toEqual({
      making_amount: 400,
      maker_extra_amount: 160,
      pattern_amount: 1000,
      maker_amount: 1560,
      jyt_fee_amount: 40,
      jyt_fee_gst_amount: 2,
      rounding: 0,
      amount: 1602,
    })
  })

  it("works both halves out on the metres billed, so they are always equal", () => {
    // 1.75 m used. JYT cuts at least 3 m; at the maker already it is 1.75 m.
    for (const [metres, base, half, total] of [[3, 2570, 257, 4084], [1.75, 1707.5, 170.75, 3049]]) {
      const cloth = priceJytMaterial({ unit_cost: 690, quantity: metres, fee_bps: rule.jyt_bps, gst_bps: 500 })
      const p = price({ making: 500, fabric_used: [cloth.cost_amount] })
      const jyt = cloth.fee_amount + p.jyt_fee_amount
      expect([cloth.cost_amount + p.making_amount, p.maker_extra_amount, jyt]).toEqual([base, half, half])
      expect(base + p.maker_extra_amount + jyt + p.pattern_amount).toBe(total)
    }
    // Also at odd amounts and with two fabrics: each half is rounded line by line, the same way.
    for (let i = 1; i < 3000; i += 7) {
      const cloths = [i / 100, (i * 13) / 100].map((unit_cost) => priceJytMaterial({ unit_cost, quantity: 1.75, fee_bps: 1000, gst_bps: 500 }))
      const p = price({ making: (i * 3) / 100, fabric_used: cloths.map((c) => c.cost_amount) })
      expect(p.maker_extra_amount).toBeCloseTo(cloths[0].fee_amount + cloths[1].fee_amount + p.jyt_fee_amount, 6)
    }
  })

  it("rounds each half to the paisa, and the lines always add up to what is paid", () => {
    for (const [making, fabric_used] of [[333.33, 1049.97], [0.05, 0.05], [1200.55, 0], [99.99, 123.45], [1, 7.77]]) {
      const p = price({ making, fabric_used, pattern: 0 })
      const sum = p.making_amount + p.maker_extra_amount + p.pattern_amount + p.jyt_fee_amount + p.jyt_fee_gst_amount + p.rounding
      expect(sum).toBeCloseTo(p.amount, 6)
      expect(Number.isInteger(p.amount)).toBe(true)
      expect(Math.abs(p.rounding)).toBeLessThanOrEqual(0.5)
      for (const v of Object.values(p)) expect(v).toBe(Math.round(v * 100) / 100)
    }
    // 10% of 1,383.30 is 138.33; of 333.33 is 33.33.
    expect(price({ making: 333.33, fabric_used: 1049.97 })).toMatchObject({ maker_extra_amount: 138.33, jyt_fee_amount: 33.33 })
  })

  it("is on for new samples, off by the switch, and only read from a request that carries it", () => {
    expect(samplePriceRule({})).toEqual(rule)
    expect(samplePriceRule({ SAMPLE_PRICE_RULE: "off" })).toBeNull()
    const stored = { sample_maker_bps: 1000, sample_jyt_bps: 1000, sample_pattern_fee: 0 }
    expect(ruleOnRequest({ purpose: "sample", ...stored })).toEqual({ maker_bps: 1000, jyt_bps: 1000, pattern_fee: 0 })
    expect(ruleOnRequest({ purpose: "sample", sample_maker_bps: null, sample_jyt_bps: null, sample_pattern_fee: null })).toBeNull()
    expect(ruleOnRequest({ purpose: "production", ...stored })).toBeNull()
  })

  it("asks for the pattern once, unless a new one is asked for after the first", () => {
    const made_at = "2030-01-10T00:00:00Z"
    expect(patternCost({ rule, given: null })).toBe(1000)
    expect(patternCost({ rule, given: 0 })).toBe(0)
    expect(patternCost({ rule, given: null, made_at })).toBe(0)
    expect(patternCost({ rule, given: 800, given_at: "2030-01-09T00:00:00Z", made_at })).toBe(0)
    expect(patternCost({ rule, given: 800, given_at: "2030-01-11T00:00:00Z", made_at })).toBe(800)
  })

  it("lets the maker ask less, never more than the usual or what staff set", () => {
    expect(patternRefusal(rule, 1000)).toBeNull()
    expect(patternRefusal(rule, 1001)).toMatch(/at most 1000/)
    expect(patternRefusal(rule, 1500, 1500)).toBeNull()
  })
})

describe("the pattern when the job does not end as planned", () => {
  const job = { ...price(), status: "sent", commission_bps: 0 }
  it("is paid once whatever the pieces, and a credit never eats into it", () => {
    expect(makerOwedOnJob(job, [])).toEqual({ total: 1560, fixed: 1000, pieces: 560 })
    const credit = (credit_amount: number) => [{ result: "failed", outcome: "partial_credit", credit_amount }] as any
    expect(makerOwedOnJob(job, credit(100)).total).toBe(1460)
    expect(makerOwedOnJob(job, credit(602)).total).toBe(1000)
    expect(jobPiecesAmount(job)).toBe(602)
  })
  it("is all that is owed on a job that ended after work started, and nothing before", () => {
    expect(makerOwedOnJob({ ...job, status: "cancelled" }, []).total).toBe(0)
    const kept = { ...job, status: "cancelled", pattern_kept_at: "2030-01-01" }
    expect(makerOwedOnJob(kept, []).total).toBe(1000)
    expect(makerPayoutHold(kept as any, { status: "paid" })).toBeNull()
    expect(makerPayoutHold(kept as any, { status: "deposit_paid" })).toBe("bill_not_paid")
    expect(makerPayoutHold({ ...job, status: "cancelled" } as any, { status: "paid" })).toBe("job_cancelled")
  })
  it("comes in full with a short sample: 1 of 2 pieces pays half the work and all of the pattern", () => {
    const run = { quantity: 2, produced_quantity: 1, cost_type: "total", partner_cost_estimate: 1560, fixed_pay: 1000, metadata: { source: ESTIMATE_RUN_SOURCE } } as any
    expect(runPayableOffer(run).amount).toBe(1280)
    const owed = makerOwedOnJob(job, [])
    expect(owed.fixed + owed.pieces * estimatePieceShare(run)).toBe(1280)
    expect(runPayableOffer({ ...run, fixed_pay: null }).amount).toBe(780)
  })
  it("leaves every other job as it was", () => {
    expect(makerOwedOnJob({ amount: 1000, commission_bps: 1500, status: "sent" }, [])).toEqual({ total: 850, fixed: 0, pieces: 850 })
    expect(samplePriceOnJob({ amount: 1000 })).toBeNull()
  })
  it("reads back the parts it was frozen with", () => {
    expect(samplePriceOnJob({ ...price({ making: 333.33, fabric_used: 1049.97 }) })).toEqual(price({ making: 333.33, fabric_used: 1049.97 }))
  })
})
