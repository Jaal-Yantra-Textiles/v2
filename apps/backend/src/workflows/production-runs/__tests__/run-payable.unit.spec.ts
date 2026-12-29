import {
  assessRunPayout,
  resolveRunLinePrice,
  runPayableAmount,
  runPayableOffer,
  runUnitCost,
  estimatePieceShare,
  estimatePieces,
} from "../lib/run-payable"

describe("runPayableAmount", () => {
  it("multiplies a per-unit cost by the ORDERED quantity", () => {
    expect(
      runPayableAmount({
        quantity: 9,
        produced_quantity: 7,
        partner_cost_estimate: 850,
        cost_type: "per_unit",
      } as any)
    ).toBe(7650)
  })

  it("takes a total cost verbatim", () => {
    expect(
      runPayableAmount({
        quantity: 9,
        partner_cost_estimate: 7650,
        cost_type: "total",
      })
    ).toBe(7650)
  })

  it("treats a missing cost_type as a total", () => {
    expect(
      runPayableAmount({ quantity: 9, partner_cost_estimate: 500 })
    ).toBe(500)
  })

  it("falls back to one unit when a per-unit run has no quantity", () => {
    expect(
      runPayableAmount({ partner_cost_estimate: 500, cost_type: "per_unit" })
    ).toBe(500)
  })

  it("rounds to two decimals", () => {
    expect(
      runPayableAmount({
        quantity: 3,
        partner_cost_estimate: 10.005,
        cost_type: "per_unit",
      })
    ).toBe(30.02)
  })

  it("is zero for a run with no usable cost", () => {
    expect(runPayableAmount({ quantity: 5 })).toBe(0)
    expect(runPayableAmount({ partner_cost_estimate: 0 })).toBe(0)
    expect(runPayableAmount({ partner_cost_estimate: -5 })).toBe(0)
    expect(runPayableAmount(null)).toBe(0)
  })
})

describe("assessRunPayout", () => {
  const completed = {
    id: "run_1",
    status: "completed",
    design_id: "des_1",
    partner_id: "part_1",
    quantity: 4,
    partner_cost_estimate: 100,
    cost_type: "per_unit" as const,
  }

  /**
   * #2028 item 5. The platform pays for work it commissioned. A run the
   * partner raised on their own design (`metadata.source: "partner.self_serve"`,
   * stamped by `POST /partners/designs/:id/production-runs`) is their own cost.
   *
   * The marker was written in one place and read in NONE, so a partner's own
   * job was indistinguishable from commissioned work and auto-drafted a payout
   * on completion like any other run.
   */
  describe("a partner's own production is not a platform payable", () => {
    const selfServe = {
      ...completed,
      metadata: { source: "partner.self_serve" },
    }

    it("refuses a self-serve run", () => {
      expect(assessRunPayout(selfServe)).toEqual({
        eligible: false,
        reason: "partner_self_serve",
      })
    })

    it("refuses it for WHOSE work it is, not for the money on it", () => {
      // Ordered before the cost checks on purpose: the reason a caller logs
      // must stay true the day someone fills the cost in, and must not change
      // when they don't.
      expect(
        assessRunPayout({ ...selfServe, partner_cost_estimate: null })
      ).toEqual({ eligible: false, reason: "partner_self_serve" })
    })

    it("leaves a commissioned run with other metadata payable", () => {
      // The guard keys on the marker, not on the presence of metadata — a run
      // carrying anything else must still bill.
      expect(
        assessRunPayout({ ...completed, metadata: { source: "admin.designs.manual" } })
      ).toMatchObject({ eligible: true, amount: 400 })
      expect(
        assessRunPayout({ ...completed, metadata: {} })
      ).toMatchObject({ eligible: true, amount: 400 })
    })
  })

  it("accepts a completed run with a design, a partner and a cost", () => {
    expect(assessRunPayout(completed)).toEqual({
      eligible: true,
      design_id: "des_1",
      partner_id: "part_1",
      amount: 400,
      quantity: 4,
      unit_amount: 100,
    })
  })

  // The breakdown exists so a payment line can say "4 x 100". If it did not
  // reconcile with the total it would be worse than absent: a partner would be
  // shown arithmetic that does not produce the number they were paid.
  it("a per-unit rate × quantity reproduces the total; a total carries no rate (#3095)", () => {
    const perUnit = assessRunPayout(completed)
    if (!perUnit.eligible) throw new Error("expected an eligible payout")
    expect(perUnit.unit_amount! * perUnit.quantity).toBeCloseTo(perUnit.amount, 2)

    const total = assessRunPayout({ ...completed, cost_type: "total", partner_cost_estimate: 400 })
    if (!total.eligible) throw new Error("expected an eligible payout")
    expect(total.amount).toBe(400)
    expect(total.unit_amount).toBeNull()
  })

  it("a total stays the agreed total, never a rounded rate × quantity (#1596, #3095)", () => {
    const payout = assessRunPayout({
      ...completed,
      cost_type: "total",
      quantity: 9,
      produced_quantity: 9,
      partner_cost_estimate: 10000,
    } as any)
    if (!payout.eligible) throw new Error("expected an eligible payout")
    expect(payout).toMatchObject({ amount: 10000, quantity: 9, unit_amount: null })
  })

  describe("#3095 pays for what was MADE, never more than was ordered", () => {
    it("ordered 10, made 8 at 1,200 → 9,600, not 12,000", () => {
      const payout = assessRunPayout({
        ...completed,
        cost_type: "per_unit",
        quantity: 10,
        produced_quantity: 8,
        partner_cost_estimate: 1200,
      } as any)
      expect(payout).toMatchObject({ eligible: true, amount: 9600, quantity: 8, unit_amount: 1200 })
    })
    it("made more than ordered → billed at the ordered quantity", () => {
      const payout = assessRunPayout({
        ...completed,
        cost_type: "per_unit",
        quantity: 10,
        produced_quantity: 12,
        partner_cost_estimate: 1200,
      } as any)
      expect(payout).toMatchObject({ amount: 12000, quantity: 10 })
    })
    it("no output recorded → the ordered quantity stands in", () => {
      const payout = assessRunPayout({
        ...completed,
        cost_type: "per_unit",
        quantity: 10,
        produced_quantity: null,
        partner_cost_estimate: 1200,
      } as any)
      expect(payout).toMatchObject({ amount: 12000, quantity: 10 })
    })
    it("the draft's figure is the payable screen's figure", () => {
      const run = { ...completed, cost_type: "per_unit", quantity: 10, produced_quantity: 7, partner_cost_estimate: 850 } as any
      const payout = assessRunPayout(run)
      const offer = runPayableOffer(run)
      if (!payout.eligible) throw new Error("expected an eligible payout")
      expect([payout.amount, payout.quantity]).toEqual([offer.amount, offer.quantity])
    })
  })

  // A per-unit run with no quantity bills one unit (runPayableAmount's own
  // fallback). The breakdown has to agree, or it would claim a quantity the
  // total was never multiplied by.
  it("reports one unit when a per-unit run carries no quantity", () => {
    const payout = assessRunPayout({ ...completed, quantity: null })
    if (!payout.eligible) throw new Error("expected an eligible payout")
    expect(payout).toMatchObject({ amount: 100, quantity: 1, unit_amount: 100 })
  })

  it("refuses a run that has not completed", () => {
    expect(assessRunPayout({ ...completed, status: "in_progress" })).toEqual({
      eligible: false,
      reason: "run_not_completed",
    })
  })

  it("refuses a run with no design or no partner", () => {
    expect(assessRunPayout({ ...completed, design_id: null })).toEqual({
      eligible: false,
      reason: "no_design",
    })
    expect(assessRunPayout({ ...completed, partner_id: null })).toEqual({
      eligible: false,
      reason: "no_partner",
    })
  })

  it("refuses a run with no agreed cost rather than drafting a zero", () => {
    expect(
      assessRunPayout({ ...completed, partner_cost_estimate: null })
    ).toEqual({ eligible: false, reason: "no_cost" })
  })

  it("refuses a missing run", () => {
    expect(assessRunPayout(null)).toEqual({
      eligible: false,
      reason: "run_not_found",
    })
  })

  /**
   * #1606 — a run minted by a retail fulfilment passes every other check here:
   * completed, a design, a partner, a cost. It shipped from stock, so no
   * shop-floor work happened inside it and paying for it invents labour.
   *
   * 🔑 Nothing emits `production_run.completed` for one today
   * (`complete-provenance-run` deliberately stays silent), so this guard is
   * defensive — it is what stops a phantom payout the day that changes.
   */
  it("refuses a run minted by a retail fulfilment", () => {
    expect(
      assessRunPayout({
        ...completed,
        metadata: { source: "order.fulfillment_created", design_backed: true },
      })
    ).toEqual({ eligible: false, reason: "provenance_run" })
  })

  it("still pays a real run that merely carries other metadata", () => {
    const verdict = assessRunPayout({
      ...completed,
      metadata: { source: "partner_dispatch", note: "rush" },
    })
    expect(verdict.eligible).toBe(true)
  })
})

/**
 * #1554 — `updateDesignOnCompleteStep` wrote `partner_cost_estimate` RAW into
 * `design.production_cost` / `estimated_cost`, which are PER FINISHED UNIT
 * columns. A run of 9 completed at 7650 TOTAL stamped 7650 as the per-unit
 * cost. Per-unit runs happened to land correctly; total runs did not.
 *
 * 🔑 The first two tests fail against the old `cost_value: partner_cost_estimate`.
 */
describe("runUnitCost", () => {
  it("divides a total by the ordered quantity", () => {
    expect(
      runUnitCost({ quantity: 9, partner_cost_estimate: 7650, cost_type: "total" })
    ).toBe(850)
  })

  it("reads an absent cost_type as a total, like every other reader does", () => {
    // Matches getActualProductionCostStep: `cost_type === "per_unit" ? est : est / qty`.
    // Splitting from that convention would make the design disagree with the
    // estimator about what the same run cost.
    expect(runUnitCost({ quantity: 4, partner_cost_estimate: 400 })).toBe(100)
  })

  it("takes a per-unit cost verbatim", () => {
    expect(
      runUnitCost({ quantity: 9, partner_cost_estimate: 850, cost_type: "per_unit" })
    ).toBe(850)
  })

  it("is the inverse of runPayableAmount", () => {
    const run = {
      quantity: 9,
      partner_cost_estimate: 850,
      cost_type: "per_unit" as const,
    }
    expect(runUnitCost(run) * 9).toBeCloseTo(runPayableAmount(run), 2)
  })

  it("falls back to one unit when a total run has no quantity", () => {
    expect(runUnitCost({ partner_cost_estimate: 500, cost_type: "total" })).toBe(500)
  })

  it("is zero for a run with no usable cost", () => {
    expect(runUnitCost({ quantity: 5 })).toBe(0)
    expect(runUnitCost({ partner_cost_estimate: -5 })).toBe(0)
    expect(runUnitCost(null)).toBe(0)
  })
})

/**
 * #1596 — a `total` run must not be re-priced by dividing and re-multiplying.
 *
 * Founder's rule, 2026-08-29: the total was the price for the JOB. What was
 * produced is reported as produced, and rounding must never move the money.
 */
describe("runPayableOffer — a total is the agreed price, verbatim", () => {
  const totalRun = (over: Record<string, any> = {}) => ({
    id: "run_1",
    partner_cost_estimate: 10000,
    cost_type: "total" as const,
    quantity: 7,
    produced_quantity: 7,
    ...over,
  })

  it("bills the agreed total exactly — no rounding drift", () => {
    // Was ₹9,999.99: 10000/7 = 1428.57, x7 = 9999.99. A paisa lost to a
    // division nobody asked for.
    const offer = runPayableOffer(totalRun())

    expect(offer.amount).toBe(10000)
    expect(offer.quantity).toBe(7)
  })

  it("does NOT discount a partially completed run", () => {
    // 🔴 Was ₹7,777.77 on ₹10,000 agreed — a 22% cut nobody decided.
    const offer = runPayableOffer(totalRun({ quantity: 9, produced_quantity: 7 }))

    expect(offer.amount).toBe(10000)
    // What was produced is still reported as produced.
    expect(offer.quantity).toBe(7)
    expect(offer.quantity_basis).toBe("produced")
  })

  it("reports the per-unit figure as DERIVED, for display only", () => {
    const offer = runPayableOffer(totalRun())

    expect(offer.unit_amount).toBe(1428.57)
    expect(offer.unit_is_derived).toBe(true)
    // The point of the flag: this does not reproduce the amount.
    expect(offer.unit_amount * offer.quantity).not.toBe(offer.amount)
  })

  it("treats an ABSENT cost_type as a total, like every other reader", () => {
    const offer = runPayableOffer(totalRun({ cost_type: null }))

    expect(offer.amount).toBe(10000)
    expect(offer.unit_is_derived).toBe(true)
  })

  it("still multiplies a per_unit rate by what was produced", () => {
    const offer = runPayableOffer({
      id: "run_1",
      partner_cost_estimate: 1200,
      cost_type: "per_unit",
      quantity: 9,
      produced_quantity: 7,
    })

    expect(offer.amount).toBe(8400)
    expect(offer.unit_amount).toBe(1200)
    expect(offer.unit_is_derived).toBe(false)
  })

  it("is not payable with no agreed cost, and bills nothing", () => {
    const offer = runPayableOffer(totalRun({ partner_cost_estimate: null }))

    expect(offer.payable).toBe(false)
    expect(offer.amount).toBe(0)
  })

  /**
   * #1676 — the offer is what an operator reads and then acts on, and the write
   * guard now refuses a claim above the run's agreed quantity, including its
   * first. Offering more than that would put a number on the screen that
   * `create` rejects — the very defect `runPayableOffer` exists to prevent.
   */
  it("never offers MORE units than were ordered", () => {
    const offer = runPayableOffer({
      id: "run_1",
      partner_cost_estimate: 1200,
      cost_type: "per_unit",
      quantity: 9,
      produced_quantity: 12,
    })

    expect(offer.quantity).toBe(9)
    // Honest about the clamp: a produced figure cut back to ordered IS ordered.
    expect(offer.quantity_basis).toBe("ordered")
    expect(offer.amount).toBe(10800)
  })

  it("offers what was made when the run has NO agreed quantity", () => {
    // An open-ended run (#1676) has no ordered figure to clamp against.
    const offer = runPayableOffer({
      id: "run_1",
      partner_cost_estimate: 1200,
      cost_type: "per_unit",
      quantity: null,
      produced_quantity: 12,
    })

    expect(offer.quantity).toBe(12)
    expect(offer.quantity_basis).toBe("produced")
    expect(offer.amount).toBe(14400)
  })
})

describe("resolveRunLinePrice — a derived rate is never written down", () => {
  it("records NO unit_amount for a total-priced run", () => {
    // Writing 1428.57 would state a price nobody agreed to.
    const price = resolveRunLinePrice([
      {
        id: "run_1",
        partner_cost_estimate: 10000,
        cost_type: "total",
        quantity: 7,
        produced_quantity: 7,
      } as any,
    ])

    expect(price?.amount).toBe(10000)
    expect(price?.unit_amount).toBeNull()
  })

  it("still records an agreed per_unit rate", () => {
    const price = resolveRunLinePrice([
      {
        id: "run_1",
        partner_cost_estimate: 1200,
        cost_type: "per_unit",
        quantity: 7,
        produced_quantity: 7,
      } as any,
    ])

    expect(price?.amount).toBe(8400)
    expect(price?.unit_amount).toBe(1200)
  })
})

describe("founder 2026-12-28 — a maker's estimate job is paid for the pieces that ARRIVED", () => {
  const estimate = { metadata: { source: "partner.estimate_accepted" } }
  const job = (over: Record<string, any> = {}) =>
    ({
      id: "run_b",
      design_id: "d",
      partner_id: "maker_b",
      status: "completed",
      quantity: 6,
      cost_type: "total",
      partner_cost_estimate: 9000,
      ...estimate,
      ...over,
    }) as any

  it("a fixed total of ₹9,000 for 6, with 5 arrived, pays ₹7,500", () => {
    const offer = runPayableOffer(job({ produced_quantity: 6, arrived_quantity: 5 }))
    expect(offer).toMatchObject({ amount: 7500, quantity: 5, quantity_basis: "arrived", unit_amount: 1500, unit_is_derived: true })
    expect(assessRunPayout(job({ produced_quantity: 6, arrived_quantity: 5 }))).toMatchObject({ eligible: true, amount: 7500, quantity: 5, unit_amount: null })
  })

  it("the maker's net (₹7,650 for 6) is pro-rated the same way: 5 arrived → ₹6,375", () => {
    expect(runPayableOffer(job({ partner_cost_estimate: 7650, produced_quantity: 5 })).amount).toBe(6375)
    expect(runPayableOffer(job({ partner_cost_estimate: 7650, produced_quantity: 6, arrived_quantity: 5 })).amount).toBe(6375)
  })

  it("before any count, what was MADE is paid; all 6 made and none counted pays the whole total", () => {
    expect(runPayableOffer(job({ produced_quantity: 5 }))).toMatchObject({ amount: 7500, quantity_basis: "produced" })
    expect(runPayableOffer(job({ produced_quantity: 6 }))).toMatchObject({ amount: 9000, quantity: 6 })
  })

  it("never more than ordered: 8 counted on an order of 6 pays the agreed total", () => {
    expect(runPayableOffer(job({ produced_quantity: 6, arrived_quantity: 8 }))).toMatchObject({ amount: 9000, quantity: 6 })
  })

  it("nothing arrived pays nothing — and the draft is refused as no_cost, not written at ₹0", () => {
    expect(runPayableOffer(job({ produced_quantity: 6, arrived_quantity: 0 })).amount).toBe(0)
    expect(assessRunPayout(job({ produced_quantity: 6, arrived_quantity: 0 }))).toEqual({ eligible: false, reason: "no_cost" })
  })

  it("a per-piece estimate job also counts what arrived once counted: ₹800 x 5", () => {
    const perUnit = job({ cost_type: "per_unit", partner_cost_estimate: 800, produced_quantity: 6, arrived_quantity: 5 })
    expect(runPayableOffer(perUnit)).toMatchObject({ amount: 4000, quantity: 5, unit_amount: 800, unit_is_derived: false })
  })

  it("money is rounded to 2 decimals: ₹10,000 for 9 with 7 arrived is ₹7,777.78", () => {
    expect(runPayableOffer(job({ quantity: 9, partner_cost_estimate: 10000, produced_quantity: 9, arrived_quantity: 7 })).amount).toBe(7777.78)
  })

  it("a run that is NOT an estimate job keeps the agreed total verbatim (#1596)", () => {
    const ordinary = job({ metadata: { source: "admin.designs.manual" }, produced_quantity: 5 })
    expect(runPayableOffer(ordinary)).toMatchObject({ amount: 9000, quantity: 5, quantity_basis: "produced" })
  })

  it("the share the payout cap uses agrees with the offer", () => {
    expect(estimatePieceShare(job({ produced_quantity: 6, arrived_quantity: 5 }))).toBeCloseTo(5 / 6)
    expect(estimatePieceShare(job({ metadata: {}, produced_quantity: 5 }))).toBe(1)
    expect(estimatePieces(job({}))).toEqual({ pieces: 6, ordered: 6, basis: "ordered" })
  })
})

describe("a recorded 0 made pays 0; only a count never recorded falls back", () => {
  const perPiece = (over: Record<string, unknown> = {}) =>
    ({
      id: "run_zero",
      status: "completed",
      design_id: "des_1",
      partner_id: "part_1",
      quantity: 10,
      cost_type: "per_unit",
      partner_cost_estimate: 120,
      ...over,
    }) as any

  it.each([[{ rejected_quantity: 10 }], [{}]])("0 good of 10 at 120 each is 0, and nothing is drafted (%j)", (over) => {
    const run = perPiece({ produced_quantity: 0, ...over })
    expect(runPayableOffer(run)).toMatchObject({ amount: 0, quantity: 0, quantity_basis: "produced", unit_amount: 120 })
    expect(assessRunPayout(run)).toEqual({ eligible: false, reason: "no_cost" })
  })

  it("no count recorded still offers the ordered 10", () => {
    for (const produced_quantity of [null, undefined]) {
      expect(runPayableOffer(perPiece({ produced_quantity }))).toMatchObject({ amount: 1200, quantity: 10, quantity_basis: "ordered" })
    }
  })

  it("an estimate job reads the same: a recorded 0 earns none of its total", () => {
    const run = perPiece({ metadata: { source: "partner.estimate_accepted" }, cost_type: "total", partner_cost_estimate: 5000, produced_quantity: 0 })
    expect(runPayableOffer(run)).toMatchObject({ amount: 0, quantity: 0 })
  })
})
