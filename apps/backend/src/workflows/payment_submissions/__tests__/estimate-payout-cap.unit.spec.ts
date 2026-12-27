import { estimatePayoutOverCap } from "../lib/estimate-payout-cap"

/**
 * A payout carrying maker estimate jobs never asks more than the maker is owed
 * for them. It used to be capped only when it carried exactly ONE estimate run.
 */
describe("estimatePayoutOverCap", () => {
  const owed = new Map([
    ["run_a", 6800],
    ["run_b", 4080],
  ])

  it("one job at or under what is owed passes; over it is refused", () => {
    expect(estimatePayoutOverCap({ items: [{ amount: 6800, production_run_ids: ["run_a"] }], owed })).toBeNull()
    expect(estimatePayoutOverCap({ items: [{ amount: 9600, production_run_ids: ["run_a"] }], owed })).toEqual({
      run_id: "run_a",
      asked: 9600,
      owed: 6800,
    })
  })

  it("TWO jobs: each is capped (the old rule let any figure through)", () => {
    const items = [
      { amount: 6800, production_run_ids: ["run_a"] },
      { amount: 9600, production_run_ids: ["run_b"] },
    ]
    expect(estimatePayoutOverCap({ items, owed })).toMatchObject({ run_id: "run_b", owed: 4080 })
    expect(
      estimatePayoutOverCap({
        items: [
          { amount: 6800, production_run_ids: ["run_a"] },
          { amount: 4080, production_run_ids: ["run_b"] },
        ],
        owed,
      })
    ).toBeNull()
  })

  it("held twins of one job add up against that job", () => {
    const items = [
      { amount: 5780, production_run_ids: ["run_a"] },
      { amount: 1020, production_run_ids: ["run_a"] },
    ]
    expect(estimatePayoutOverCap({ items, owed })).toBeNull()
    expect(estimatePayoutOverCap({ items: [...items, { amount: 100, production_run_ids: ["run_a"] }], owed })).toMatchObject({ run_id: "run_a" })
  })

  it("a job beside other work: the other lines are not capped, the whole is", () => {
    const items = [
      { amount: 6800, production_run_ids: ["run_a"] },
      { amount: 2000, production_run_ids: ["run_other"] },
    ]
    expect(estimatePayoutOverCap({ items, owed, total_amount: 8800 })).toBeNull()
    // An override is one figure for the whole payout: capped in all.
    expect(estimatePayoutOverCap({ items, owed, amount_override: 8800 })).toBeNull()
    expect(estimatePayoutOverCap({ items, owed, amount_override: 9600 })).toEqual({ run_id: null, asked: 9600, owed: 8800 })
  })

  it("one line over two jobs is capped by both together", () => {
    const items = [{ amount: 11000, production_run_ids: ["run_a", "run_b"] }]
    expect(estimatePayoutOverCap({ items, owed, total_amount: 11000 })).toMatchObject({ run_id: null, owed: 10880 })
    expect(estimatePayoutOverCap({ items: [{ amount: 10880, production_run_ids: ["run_a", "run_b"] }], owed })).toBeNull()
  })
})
