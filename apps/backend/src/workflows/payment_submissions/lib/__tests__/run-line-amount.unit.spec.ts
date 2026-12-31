import { resolveRunLineAmount } from "../run-line-amount"

/** The seven runs behind retail order #5002, as read from production. */
const ORDER_5002_RUNS = [
  "prod_run_01FAKE00900000000000000090",
  "prod_run_01FAKE00910000000000000091",
  "prod_run_01FAKE00920000000000000092",
  "prod_run_01FAKE00930000000000000093",
  "prod_run_01FAKE00940000000000000094",
  "prod_run_01FAKE00950000000000000095",
  "prod_run_01FAKE00960000000000000096",
].map((id) => ({
  id,
  quantity: 1,
  produced_quantity: 1,
  partner_cost_estimate: null,
  cost_type: "total",
}))

describe("resolveRunLineAmount", () => {
  it("bills the order #5002 payout as one line claiming all seven runs", () => {
    const line = resolveRunLineAmount({ runs: ORDER_5002_RUNS, amount: 8974 })

    expect(line.amount).toBe(8974)
    expect(line.quantity).toBe(7)
    // A typed total carries no rate — 8974/7 = 1282 is a figure nobody agreed to.
    expect(line.unit_amount).toBeNull()
    expect(line.cost_breakdown.run_ids).toHaveLength(7)
    expect(line.cost_breakdown.basis).toBe("explicit_total")
  })

  /**
   * 🔴 The load-bearing test. All seven runs carry `partner_cost_estimate:
   * null`, so derivation yields 0 — and 0 passes every `!= null` check, sums
   * cleanly, and renders as a real payout of nothing (#1563, #1564).
   */
  it("REFUSES to write a zero line when the runs carry no cost", () => {
    expect(() =>
      resolveRunLineAmount({
        runs: ORDER_5002_RUNS,
        deriveAmount: () => 0,
      })
    ).toThrow(/must bill a positive amount/)
  })

  it("names the runs in the refusal so an operator knows what to price", () => {
    expect(() =>
      resolveRunLineAmount({ runs: ORDER_5002_RUNS, deriveAmount: () => 0 })
    ).toThrow(/prod_run_01FAKE00900000000000000090/)
  })

  it("refuses a negative explicit amount", () => {
    expect(() =>
      resolveRunLineAmount({ runs: ORDER_5002_RUNS, amount: -100 })
    ).toThrow(/must bill a positive amount/)
  })

  it("refuses a line naming no runs at all", () => {
    expect(() => resolveRunLineAmount({ runs: [], amount: 100 })).toThrow(
      /at least one production run/
    )
  })

  it("derives from the runs when they do carry a cost", () => {
    const line = resolveRunLineAmount({
      runs: [
        { id: "run_a", quantity: 1, produced_quantity: 1, partner_cost_estimate: 810 },
        { id: "run_b", quantity: 1, produced_quantity: 1, partner_cost_estimate: 1110 },
      ],
      deriveAmount: (run) => Number(run.partner_cost_estimate ?? 0),
    })

    expect(line.amount).toBe(1920)
    expect(line.quantity).toBe(2)
    expect(line.unit_amount).toBe(960)
    expect(line.cost_breakdown.basis).toBe("derived_from_runs")
  })

  /**
   * The embroidered-jacket case: ordered 9, produced 7. Billing the ordered
   * figure overpays by two garments — `runPayableAmount` multiplies by ordered,
   * which is exactly the disagreement #1596 is about.
   */
  it("counts PRODUCED quantity, not ordered", () => {
    const line = resolveRunLineAmount({
      runs: [{ id: "run_a", quantity: 9, produced_quantity: 7 }],
      amount: 10000,
    })

    expect(line.quantity).toBe(7)
  })

  it("falls back to ordered quantity when produced was never recorded", () => {
    const line = resolveRunLineAmount({
      runs: [{ id: "run_a", quantity: 4, produced_quantity: null }],
      amount: 400,
    })

    expect(line.quantity).toBe(4)
  })

  it("treats a produced quantity of 0 as 0, not as unrecorded", () => {
    // A run that produced nothing is not a run that forgot to say.
    const line = resolveRunLineAmount({
      runs: [
        { id: "run_a", quantity: 5, produced_quantity: 0 },
        { id: "run_b", quantity: 5, produced_quantity: 3 },
      ],
      amount: 300,
    })

    expect(line.quantity).toBe(3)
  })

  it("lets an explicit quantity override the derived one", () => {
    const line = resolveRunLineAmount({
      runs: [{ id: "run_a", quantity: 9, produced_quantity: 7 }],
      amount: 10000,
      quantity: 9,
    })

    expect(line.quantity).toBe(9)
  })

  it("never lets quantity fall to 0 and produce a divide-by-zero rate", () => {
    const line = resolveRunLineAmount({
      runs: [{ id: "run_a", quantity: 0, produced_quantity: 0 }],
      amount: 500,
    })

    expect(line.quantity).toBe(1)
    expect(Number.isFinite(line.amount)).toBe(true)
  })

  it("rounds an explicit amount to paise", () => {
    const line = resolveRunLineAmount({
      runs: ORDER_5002_RUNS,
      amount: 8973.567,
    })

    expect(line.amount).toBe(8973.57)
  })
})

describe("#3095 a run line never bills more pieces than were ordered", () => {
  it("made 12 of 10 → quantity 10", () => {
    const r = resolveRunLineAmount({
      runs: [{ id: "run_1", quantity: 10, produced_quantity: 12 } as any],
      amount: 5000,
    })
    expect(r.quantity).toBe(10)
  })
})
