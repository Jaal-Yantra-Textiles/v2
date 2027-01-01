import { describe, expect, it } from "vitest"

import {
  defaultRunQuantity,
  describeLine,
  groupIntoRateBands,
  money,
  perUnit,
  provenanceLabel,
  runBillsVerbatimTotal,
  runLineAmount,
  runNeedsTypedPrice,
  summariseItems,
} from "../payment-submission-money"

/**
 * The detail screen is where a partner checks what they were actually paid
 * for. Every case below is one where the old screen said something confidently
 * wrong, or said nothing where silence reads as reassurance.
 */
describe("money", () => {
  it("uses the submission's own currency, not a hardcoded rupee", () => {
    // 🔴 The page printed `₹` in front of every amount while `currency` is a
    // real column. The number was right and the label was a lie.
    expect(money(1000, "usd")).toContain("1,000")
    expect(money(1000, "usd")).not.toContain("₹")
  })

  it("defaults to INR, which is what the column defaults to", () => {
    expect(money(850)).toContain("850")
  })

  it("is case-insensitive about the code", () => {
    expect(money(5, "EUR")).toBe(money(5, "eur"))
  })

  it("shows the number and the code rather than blanking on an unknown code", () => {
    // A currency we cannot format must not erase what a partner is owed.
    const out = money(1234, "zzz")
    expect(out).toContain("1,234")
    expect(out).toContain("ZZZ")
  })

  it("renders a dash for a missing amount rather than a confident zero", () => {
    expect(money(null)).toBe("—")
    expect(money(undefined)).toBe("—")
    expect(money("not a number")).toBe("—")
  })

  it("renders a real zero as zero", () => {
    // 0 is a legitimate amount here; only null/undefined are "no answer".
    expect(money(0, "inr")).toContain("0")
    expect(money(0, "inr")).not.toBe("—")
  })
})

describe("perUnit", () => {
  it("says what the line bills: quantity × rate", () => {
    const out = perUnit({ quantity: 9, unit_amount: 850 }, "inr")
    expect(out).toContain("9 ×")
    expect(out).toContain("850")
  })

  it("🔴 refuses to invent a rate by dividing the total", () => {
    // `amount` is authoritative; a line with no `unit_amount` never carried a
    // rate. Deriving one would show a number nobody entered as though the
    // partner had agreed to it.
    expect(perUnit({ quantity: 9, amount: 7650 }, "inr")).toBeNull()
    expect(perUnit({ quantity: 9, unit_amount: null, amount: 7650 })).toBeNull()
  })

  it("refuses a nonsense quantity rather than printing it", () => {
    expect(perUnit({ quantity: 0, unit_amount: 850 })).toBeNull()
    expect(perUnit({ quantity: -3, unit_amount: 850 })).toBeNull()
    expect(perUnit({ unit_amount: 850 })).toBeNull()
  })

  it("refuses a non-numeric rate", () => {
    expect(perUnit({ quantity: 2, unit_amount: "eight fifty" })).toBeNull()
  })

  it("handles a quantity of 1 without pretending it is special", () => {
    expect(perUnit({ quantity: 1, unit_amount: 850 }, "inr")).toContain("1 ×")
  })
})

/**
 * 🔴 `production_run_ids IS NULL` was doing the work of three different facts,
 * which is why `run_provenance` exists. These cases pin that the reader asks
 * the column rather than re-deriving the ambiguity.
 */
describe("provenanceLabel", () => {
  it("names the runs when they are recorded", () => {
    expect(provenanceLabel({
      run_provenance: "recorded",
      production_run_ids: ["run_1", "run_2"],
    })).toEqual({ text: "2 production runs", muted: false })
  })

  it("singularises one run", () => {
    expect(provenanceLabel({
      run_provenance: "recorded",
      production_run_ids: ["run_1"],
    })?.text).toBe("1 production run")
  })

  it("says nothing for work that no run produced", () => {
    // `no_run` is correct and final — a task, or a hand-picked design.
    expect(provenanceLabel({ run_provenance: "no_run" })).toBeNull()
    expect(
      provenanceLabel({ run_provenance: "no_run", production_run_ids: [] })
    ).toBeNull()
  })

  it("🔴 admits when run work was billed but never written down", () => {
    // Silence here would read as "no runs involved", which is the opposite of
    // what `not_recorded` means: it paid for run work we cannot identify.
    expect(provenanceLabel({ run_provenance: "not_recorded" })).toEqual({
      text: "Runs not recorded on this line",
      muted: true,
    })
  })

  it("🔴 does not let a 'recorded' line with no ids read as reassurance", () => {
    // A line claiming `recorded` while naming nothing is `not_recorded`
    // wearing the wrong label. It must not say "0 production runs" or go
    // quiet — both read as "nothing to see here".
    expect(provenanceLabel({
      run_provenance: "recorded",
      production_run_ids: [],
    })).toEqual({ text: "Runs not recorded on this line", muted: true })
  })

  it("says nothing when the column is absent entirely", () => {
    // An old row from before the column existed. We genuinely do not know, and
    // the honest default lives in the workflow, not in a guess on the screen.
    expect(provenanceLabel({})).toBeNull()
  })
})

/**
 * Per-piece prices (#1596). A partner may charge different rates for different
 * pieces of one run; before this, such a line's `unit_amount` was null and the
 * screen showed no breakdown at all — so a partner could not see the rates they
 * had themselves quoted.
 */
describe("perUnit — per-piece price bands", () => {
  it("shows every band on a mixed-price line", () => {
    const text = perUnit(
      {
        quantity: 4,
        unit_amount: null,
        rate_breakdown: [
          { quantity: 3, unit_amount: 850 },
          { quantity: 1, unit_amount: 1200 },
        ],
      },
      "inr"
    )

    expect(text).toContain("3 ×")
    expect(text).toContain("1 ×")
    expect(text).toContain("+")
  })

  it("ignores a single band — that is an ordinary priced line", () => {
    const text = perUnit(
      {
        quantity: 9,
        unit_amount: 850,
        rate_breakdown: [{ quantity: 9, unit_amount: 850 }],
      },
      "inr"
    )

    expect(text).toContain("9 ×")
    expect(text).not.toContain("+")
  })

  it("still says nothing for a typed total with no bands", () => {
    expect(perUnit({ quantity: 1, unit_amount: null }, "inr")).toBeNull()
  })

  it("never renders a malformed band as NaN at a partner", () => {
    const text = perUnit(
      {
        quantity: 4,
        unit_amount: null,
        rate_breakdown: [
          { quantity: 3, unit_amount: 850 },
          { quantity: "many", unit_amount: 1200 },
        ],
      },
      "inr"
    )

    expect(text).toBeNull()
  })
})

/**
 * The partner create screen's half of #1596. It collapsed two runs of one
 * design at different rates into a typed line TOTAL — the money right and the
 * account of how it was reached discarded — because there was no way to send
 * the bands. This is that grouping.
 *
 * 🔴 Mirrors `groupIntoRateBands` in the backend, which owns the shape. These
 * cases exist so the two cannot drift apart silently: the backend validator
 * refuses fewer than two bands and refuses a non-positive figure, and a screen
 * that disagrees turns a mistyped box into a 400 for the whole submission.
 */
describe("groupIntoRateBands (#1596)", () => {
  it("merges runs at the same rate and orders the bands by rate", () => {
    expect(
      groupIntoRateBands([
        { quantity: 1, unit_amount: 1200 },
        { quantity: 2, unit_amount: 850 },
        { quantity: 1, unit_amount: 850 },
      ])
    ).toEqual([
      { quantity: 3, unit_amount: 850 },
      { quantity: 1, unit_amount: 1200 },
    ])
  })

  it("does not depend on the order runs were ticked", () => {
    expect(
      groupIntoRateBands([
        { quantity: 1, unit_amount: 1200 },
        { quantity: 3, unit_amount: 850 },
      ])
    ).toEqual(
      groupIntoRateBands([
        { quantity: 3, unit_amount: 850 },
        { quantity: 1, unit_amount: 1200 },
      ])
    )
  })

  it("returns null when one rate covers every run — that is an ordinary line", () => {
    expect(
      groupIntoRateBands([
        { quantity: 3, unit_amount: 850 },
        { quantity: 5, unit_amount: 850 },
      ])
    ).toBeNull()
    expect(groupIntoRateBands([])).toBeNull()
    expect(groupIntoRateBands(null)).toBeNull()
  })

  it("drops figures the backend validator would refuse", () => {
    expect(
      groupIntoRateBands([
        { quantity: 3, unit_amount: 850 },
        { quantity: 0, unit_amount: 1200 },
        { quantity: 1, unit_amount: 1200 },
      ])
    ).toEqual([
      { quantity: 3, unit_amount: 850 },
      { quantity: 1, unit_amount: 1200 },
    ])
  })

  it("keeps a summed fractional quantity off the float's edge", () => {
    expect(
      groupIntoRateBands([
        { quantity: 0.1, unit_amount: 850 },
        { quantity: 0.2, unit_amount: 850 },
        { quantity: 1, unit_amount: 1200 },
      ])
    ).toEqual([
      { quantity: 0.3, unit_amount: 850 },
      { quantity: 1, unit_amount: 1200 },
    ])
  })

  it("sums to exactly the total the collapsed line used to send", () => {
    const runs = [
      { quantity: 3, unit_amount: 850 },
      { quantity: 1, unit_amount: 1200 },
    ]
    const bands = groupIntoRateBands(runs)!
    const banded = bands.reduce((s, b) => s + b.quantity * b.unit_amount, 0)
    const oldTotal = runs.reduce((s, r) => s + r.quantity * r.unit_amount, 0)
    expect(Math.round(banded * 100) / 100).toBe(Math.round(oldTotal * 100) / 100)
  })
})

/**
 * #1679 on the PARTNER side, and #1676's remainder.
 *
 * This screen used to compute `unit_amount × quantity` for every run, so a job
 * agreed at ₹10,000 as a TOTAL — 9 ordered, 7 made — was offered at ₹7,777.77
 * here while the admin screen offered ₹10,000 for the same run on the same day.
 * A partner submitting their own draft under-claimed by 22%, and by a paisa
 * even when produced equalled ordered.
 */
describe("runLineAmount — a total is the agreed price (#1679)", () => {
  const totalRun = {
    quantity: 7,
    rate: 1111.11,
    amount: 10000,
    unit_is_derived: true,
    hasTypedRate: false,
  }

  it("bills the agreed total verbatim, not the derived rate × quantity", () => {
    expect(runLineAmount(totalRun)).toBe(10000)
    expect(runLineAmount(totalRun)).not.toBe(7777.77)
  })

  it("loses no paisa when produced equals ordered", () => {
    // 10000/9 = 1111.11, × 9 = 9999.99. The rounding that made a ₹10,000 job
    // pay ₹9,999.99.
    expect(runLineAmount({ ...totalRun, quantity: 9 })).toBe(10000)
  })

  it("multiplies once a rate is typed — that is the deliberate way out", () => {
    expect(
      runLineAmount({ ...totalRun, rate: 1400, hasTypedRate: true })
    ).toBe(9800)
  })

  it("multiplies a genuine per-unit rate", () => {
    expect(
      runLineAmount({
        quantity: 7,
        rate: 1200,
        amount: 8400,
        unit_is_derived: false,
        hasTypedRate: false,
      })
    ).toBe(8400)
  })

  it("bills NOTHING for the remainder of a partly-billed total run (#1676)", () => {
    // Re-billing the total double-pays; dividing it re-prices. Neither is an
    // answer this screen may invent, so it states none and the submit guard
    // refuses until somebody types one.
    expect(
      runLineAmount({ ...totalRun, quantity: 5, alreadyPartlyBilled: true })
    ).toBe(0)
    expect(
      runNeedsTypedPrice({
        unit_is_derived: true,
        hasTypedRate: false,
        alreadyPartlyBilled: true,
      })
    ).toBe(true)
    expect(
      runBillsVerbatimTotal({
        unit_is_derived: true,
        hasTypedRate: false,
        alreadyPartlyBilled: true,
      })
    ).toBe(false)
  })

  it("prices the remainder from the moment a rate is typed", () => {
    expect(
      runLineAmount({
        ...totalRun,
        quantity: 5,
        rate: 1400,
        hasTypedRate: true,
        alreadyPartlyBilled: true,
      })
    ).toBe(7000)
  })
})

/**
 * #1710 — a submission line must RENDER, whatever it is sourced from.
 *
 * The partner detail screen partitioned `items` into `designItems` and
 * `taskItems` and drew a table for each. `source_type` has four values, so a
 * `run` or `inventory_order` line matched neither filter and appeared nowhere
 * — while still counting toward the total in the header. A partner billing for
 * goods saw a five-figure total above an empty item list.
 */
describe("describeLine", () => {
  it("labels an inventory-order line as goods, with the order on it", () => {
    const line = describeLine({
      source_type: "inventory_order",
      inventory_order_id: "inv_order_01FAKE00730000000000000073",
      inventory_order_name: "Solanki cotton",
    })

    expect(line.badge).toBe("Goods")
    expect(line.title).toBe("Solanki cotton")
    expect(line.subtitle).toBe("inv_order_01FAKE00730000000000000073")
  })

  it("labels a run line, which the two old tables could not render either", () => {
    const line = describeLine({
      source_type: "run",
      design_name: "Kala kurta",
      production_run_ids: ["run_1", "run_2"],
    })

    expect(line.badge).toBe("Run")
    expect(line.title).toBe("Kala kurta")
    expect(line.subtitle).toBe("run_1, run_2")
  })

  it("still renders a source type this build has never heard of", () => {
    /**
     * 🔑 The whole point. Adding a fourth branch to a filter fixes the two
     * types we know about today and loses the fifth one the same way — so the
     * unknown case must produce a row, not nothing.
     */
    const line = describeLine({ source_type: "commission", amount: 500 })

    expect(line.badge).toBe("Item")
    expect(line.title).toBe("Payment line")
    expect(line.subtitle).toBe("source: commission")
  })

  it("treats a line with NO source_type as a design, like every other reader", () => {
    const line = describeLine({ design_name: "Old row", design_id: "d1" })
    expect(line.badge).toBe("Design")
    expect(line.title).toBe("Old row")
  })
})

describe("summariseItems", () => {
  it("counts goods lines, which the old summary omitted entirely", () => {
    const summary = summariseItems([
      { source_type: "inventory_order" },
      { source_type: "inventory_order" },
      { source_type: "design" },
    ])

    expect(summary).toContain("2 goods lines")
    expect(summary).toContain("1 design")
  })

  it("reads an item with no source_type as a design", () => {
    expect(summariseItems([{ design_id: "d1" }])).toBe("1 design")
  })

  it("reads an item with no source_type but a task id as a task", () => {
    expect(summariseItems([{ task_id: "t1" }])).toBe("1 task")
  })

  it("names an unknown source type rather than dropping it from the count", () => {
    // Singular for one, and an "s" appended for more — an unknown label has no
    // plural we can know, so the fallback must at least not read as a count of
    // zero.
    expect(summariseItems([{ source_type: "commission" }])).toBe("1 commission")
    expect(
      summariseItems([{ source_type: "commission" }, { source_type: "commission" }])
    ).toBe("2 commissions")
  })

  it("is empty for no items, so the caller can print its own zero", () => {
    expect(summariseItems([])).toBe("")
  })
})

describe("defaultRunQuantity — made minus already billed (#2480)", () => {
  const run = (over: Partial<Parameters<typeof defaultRunQuantity>[0]>) => ({
    billing_status: "clear",
    payable_quantity: 4,
    billable_remaining: null,
    billed: null,
    ...over,
  })

  it("offers what was made on an unbilled run", () => {
    expect(defaultRunQuantity(run({}))).toBe(4)
  })

  it("offers nothing more when every unit made is already billed (9 ordered, 4 made, 4 billed)", () => {
    // The case that offered ₹4,800 again: the ordered remainder said 5 left.
    expect(
      defaultRunQuantity(
        run({
          billing_status: "partly_billed",
          billable_remaining: 5,
          billed: { claimed_quantity: 4 },
        })
      )
    ).toBe(0)
  })

  it("offers the newly made units once more output is recorded", () => {
    expect(
      defaultRunQuantity(
        run({
          billing_status: "partly_billed",
          payable_quantity: 7,
          billable_remaining: 5,
          billed: { claimed_quantity: 4 },
        })
      )
    ).toBe(3)
  })

  it("never offers more than the write guard has left", () => {
    expect(
      defaultRunQuantity(
        run({
          billing_status: "partly_billed",
          payable_quantity: 9,
          billable_remaining: 2,
          billed: { claimed_quantity: 4 },
        })
      )
    ).toBe(2)
  })

  it("treats a null remainder as no ceiling, not zero", () => {
    expect(
      defaultRunQuantity(
        run({
          billing_status: "partly_billed",
          payable_quantity: 6,
          billable_remaining: null,
          billed: { claimed_quantity: 2 },
        })
      )
    ).toBe(4)
  })
})
