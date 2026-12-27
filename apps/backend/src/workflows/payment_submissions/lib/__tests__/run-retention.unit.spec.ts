import {
  allocateDeduction,
  failurePieceRate,
  heldPayoutBlock,
  heldUntilFrom,
  resolveRetentionBps,
  retentionAppliesToRun,
  splitRetention,
} from "../run-retention"
import { mergeRetentionPolicy } from "../../../../modules/production_policy/policy-config"

describe("#3095 retention — who is held how much", () => {
  it("null partner setting → the policy default (15%)", () => {
    expect(resolveRetentionBps(null, 1500)).toBe(1500)
  })
  it("a trusted maker (0) holds nothing", () => {
    expect(resolveRetentionBps(0, 1500)).toBe(0)
  })
  it("a maker's own share wins; nonsense falls back to the default", () => {
    expect(resolveRetentionBps(1000, 1500)).toBe(1000)
    expect(resolveRetentionBps(20000, 1500)).toBe(1500)
    expect(resolveRetentionBps(-5, 1500)).toBe(1500)
  })
  it("the policy block keeps defaults for missing or out-of-range values", () => {
    expect(mergeRetentionPolicy(undefined)).toEqual({ default_bps: 1500, hold_days: 14 })
    expect(mergeRetentionPolicy({ default_bps: 500, hold_days: 7 })).toEqual({ default_bps: 500, hold_days: 7 })
    expect(mergeRetentionPolicy({ default_bps: 99999, hold_days: -1 })).toEqual({ default_bps: 1500, hold_days: 14 })
  })
})

describe("#3095 retention — the split always sums to the payout", () => {
  it("₹9,600 at 15% → ₹8,160 now + ₹1,440 held", () => {
    expect(splitRetention(9600, 1500)).toEqual({ pay_now: 8160, held: 1440 })
  })
  it("paise: ₹10,000.01 at 15% sums exactly", () => {
    const { pay_now, held } = splitRetention(10000.01, 1500)
    expect(held).toBe(1500)
    expect(Math.round((pay_now + held) * 100)).toBe(1000001)
  })
  it("0% or nothing to split → nothing held", () => {
    expect(splitRetention(9600, 0)).toEqual({ pay_now: 9600, held: 0 })
    expect(splitRetention(0, 1500)).toEqual({ pay_now: 0, held: 0 })
  })
  it("100% holds it all", () => {
    expect(splitRetention(9600, 10000)).toEqual({ pay_now: 0, held: 9600 })
  })
})

describe("#3095 a failed piece's rate", () => {
  it("per-piece run → its agreed rate", () => {
    expect(failurePieceRate({ cost_type: "per_unit", partner_cost_estimate: 1200, quantity: 10 })).toBe(1200)
  })
  it("total run → total ÷ pieces ORDERED", () => {
    expect(failurePieceRate({ cost_type: "total", partner_cost_estimate: 10000, quantity: 8 })).toBe(1250)
  })
  it("no price → null (never guessed)", () => {
    expect(failurePieceRate({ cost_type: "per_unit", partner_cost_estimate: null })).toBeNull()
    expect(failurePieceRate({ cost_type: "total", partner_cost_estimate: 500, quantity: null })).toBeNull()
  })
})

describe("#3095 a settled failure: held first, the rest owed", () => {
  it("₹1,200 with ₹1,440 held → all from held", () => {
    expect(allocateDeduction(1200, 1440)).toEqual({ from_held: 1200, to_credit: 0 })
  })
  it("₹3,600 with ₹240 held → ₹240 from held, ₹3,360 owed", () => {
    expect(allocateDeduction(3600, 240)).toEqual({ from_held: 240, to_credit: 3360 })
  })
  it("nothing held (trusted maker) → all owed", () => {
    expect(allocateDeduction(1200, 0)).toEqual({ from_held: 0, to_credit: 1200 })
  })
})

describe("#3095 when a held payout may go forward", () => {
  const now = new Date("2026-12-27T00:00:00Z")
  const held = { hold_reason: "retention", held_until: heldUntilFrom(now, 14) }
  it("not before its date", () => {
    expect(heldPayoutBlock(held, [], now)).toBe("held_until_not_reached")
  })
  it("after its date, with no failure → free", () => {
    expect(heldPayoutBlock(held, [], new Date("2027-01-11T00:00:00Z"))).toBeNull()
  })
  it("a maker-fault failure open or in rework blocks it, even after the date", () => {
    const later = new Date("2027-02-01T00:00:00Z")
    expect(heldPayoutBlock(held, [{ fault: "maker", status: "rework" }], later)).toBe("quality_failure_open")
    expect(heldPayoutBlock(held, [{ fault: "maker", status: "open" }], later)).toBe("quality_failure_open")
  })
  it("settled, reworked, waived or not-maker failures do not block", () => {
    const later = new Date("2027-02-01T00:00:00Z")
    expect(
      heldPayoutBlock(
        held,
        [
          { fault: "maker", status: "deducted" },
          { fault: "maker", status: "reworked" },
          { fault: "maker", status: "waived" },
          { fault: "not_maker", status: "open" },
        ],
        later
      )
    ).toBeNull()
  })
  it("an ordinary payout is never blocked here", () => {
    expect(heldPayoutBlock({ hold_reason: null }, [{ fault: "maker", status: "open" }], now)).toBeNull()
  })
})

describe("#3095 retention applies to ordinary runs only", () => {
  it("not a producer's maker job, not a dye job", () => {
    expect(retentionAppliesToRun({ metadata: { purchase_bill_job_id: "job_1" } })).toBe(false)
    expect(retentionAppliesToRun({ metadata: { dye_job: {} } })).toBe(false)
    expect(retentionAppliesToRun({ metadata: {} })).toBe(true)
  })
})
