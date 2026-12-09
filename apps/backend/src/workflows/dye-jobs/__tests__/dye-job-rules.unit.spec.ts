import {
  dyeJobPay,
  dyePayoutHold,
  planDyeSettle,
  sameColor,
  validateDyeJobInput,
} from "../lib/dye-job-rules"

describe("dye job rules (#2766)", () => {
  it("pays rate × metres SENT + batch fee (Sahil: 11.5 m)", () => {
    expect(dyeJobPay({ metres_sent: 11.5, rate_per_m: 40, batch_fee: 200 })).toBe(660)
    expect(dyeJobPay({ metres_sent: 11.5, rate_per_m: 0, batch_fee: 500 })).toBe(500)
    expect(dyeJobPay({ metres_sent: 3, rate_per_m: 33.333, batch_fee: 0 })).toBe(100)
  })

  it("refuses a job with no metres, negative rates, no pay, no colour, or already at the dyer", () => {
    const ok = { metres: 10, rate_per_m: 40, batch_fee: 0, from_location_id: "a", dyer_location_id: "b", target_color: "Black" }
    expect(validateDyeJobInput(ok)).toBeNull()
    expect(validateDyeJobInput({ ...ok, metres: 0 })).toBe("metres_must_be_positive")
    expect(validateDyeJobInput({ ...ok, batch_fee: -1 })).toBe("rates_cannot_be_negative")
    expect(validateDyeJobInput({ ...ok, rate_per_m: 0 })).toBe("no_pay")
    expect(validateDyeJobInput({ ...ok, target_color: "  " })).toBe("no_color")
    expect(validateDyeJobInput({ ...ok, dyer_location_id: "a" })).toBe("same_location")
  })

  it("matches colours the way people type them", () => {
    expect(sameColor(" black ", "Black")).toBe(true)
    expect(sameColor("Indigo  Blue", "indigo blue")).toBe(true)
    expect(sameColor("Black", "Blue")).toBe(false)
  })

  it("swaps only fabric counted in at the dyer's unit", () => {
    expect(planDyeSettle({ loan_status: "in_transit", received_quantity: null, metres_out: 10, return_to_origin: true }).ok).toBe(false)
    expect(planDyeSettle({ loan_status: "delivered", received_quantity: 11.5, metres_out: 0, return_to_origin: true }).ok).toBe(false)
    expect(planDyeSettle({ loan_status: "delivered", received_quantity: 11.5, metres_out: 10.8, return_to_origin: true })).toEqual({
      ok: true,
      consume: 11.5,
      stock: 10.8,
      return_quantity: 10.8,
    })
    expect(planDyeSettle({ loan_status: "delivered", received_quantity: 11.5, metres_out: 10.8, return_to_origin: false })).toEqual(
      expect.objectContaining({ ok: true, return_quantity: 0 })
    )
  })

  it("holds the dyer's payout until a check passes", () => {
    expect(dyePayoutHold(null)).toBe("not_settled")
    expect(dyePayoutHold({ settled_at: null, check: null })).toBe("not_settled")
    expect(dyePayoutHold({ settled_at: "t", check: { status: "awaiting" } })).toBe("awaiting_check")
    expect(dyePayoutHold({ settled_at: "t", check: { status: "failed" } })).toBe("check_failed")
    expect(dyePayoutHold({ settled_at: "t", check: { status: "passed" } })).toBeNull()
  })
})

import { checkCompletionOutput } from "../../production-runs/complete-production-run"

describe("completing a dye job (#2766)", () => {
  it("accepts fewer metres out than sent — shrinkage, not missing units — only for a dye job", () => {
    expect(checkCompletionOutput({ assigned: 11.5, produced: 10.8 }).ok).toBe(false)
    expect(checkCompletionOutput({ assigned: 11.5, produced: 10.8, shrinkageExpected: true })).toEqual({ ok: true, shortfall: 0 })
    // Still has to say what came out.
    expect(checkCompletionOutput({ assigned: 11.5, produced: null, shrinkageExpected: true }).ok).toBe(false)
  })
})
