import { isOpenEndedRun, runBillableCeiling } from "../run-billable-ceiling"

/**
 * #1596 short-close. The ceiling decides how much a partner may still claim, so
 * the cases that matter are the ones where it must NOT move.
 */
describe("runBillableCeiling", () => {
  it("is the ORDERED quantity while the run is open, even when less was produced", () => {
    // The whole reason short-close exists: produced is captured at completion
    // and more can legitimately follow, so 7-of-9 keeps 2 units billable.
    expect(
      runBillableCeiling({ quantity: 9, produced_quantity: 7 })
    ).toBe(9)
  })

  it("becomes the PRODUCED quantity once short-closed", () => {
    expect(
      runBillableCeiling({
        quantity: 9,
        produced_quantity: 7,
        short_closed_at: new Date("2026-08-30"),
      })
    ).toBe(7)
  })

  it("does not reduce a closed run whose output figure cannot be read", () => {
    // An absent number must never quietly cost a partner their claim.
    expect(
      runBillableCeiling({
        quantity: 9,
        produced_quantity: null,
        short_closed_at: new Date("2026-08-30"),
      })
    ).toBe(9)
    expect(
      runBillableCeiling({
        quantity: 9,
        produced_quantity: 0,
        short_closed_at: new Date("2026-08-30"),
      })
    ).toBe(9)
  })

  it("never raises the ceiling above what was ordered, even if more was produced", () => {
    expect(
      runBillableCeiling({
        quantity: 9,
        produced_quantity: 12,
        short_closed_at: new Date("2026-08-30"),
      })
    ).toBe(9)
  })

  it("returns null when the run states no ordered quantity — no ceiling is a refusal, not room", () => {
    expect(runBillableCeiling({ quantity: null })).toBeNull()
    expect(runBillableCeiling({ quantity: 0 })).toBeNull()
    expect(runBillableCeiling(null)).toBeNull()
  })

  it("reports a ceiling BELOW what may already have been billed, rather than hiding it", () => {
    // Ordered 9, billed 7 under the open ceiling, then closed at 4. There is no
    // clawback: the ceiling is honest and the write guard refuses anything more.
    expect(
      runBillableCeiling({
        quantity: 9,
        produced_quantity: 4,
        short_closed_at: new Date("2026-08-30"),
      })
    ).toBe(4)
  })

  it("accepts the string quantities the DB hands back for numeric columns", () => {
    expect(
      runBillableCeiling({
        quantity: "9",
        produced_quantity: "7",
        short_closed_at: "2026-08-30T00:00:00.000Z",
      })
    ).toBe(7)
  })
})

/**
 * #1676 — "no agreed quantity" is a DECLARATION, and it has to be spelled
 * differently from "no readable ceiling", which is a refusal.
 */
describe("isOpenEndedRun (#1676)", () => {
  it("is true only for a quantity that is explicitly null", () => {
    expect(isOpenEndedRun({ quantity: null })).toBe(true)
  })

  it("is FALSE for a quantity that is set but unusable", () => {
    // `0` is not `null`. A broken number is not a declaration, and the guards
    // still refuse on it.
    expect(isOpenEndedRun({ quantity: 0 })).toBe(false)
    expect(isOpenEndedRun({ quantity: -1 })).toBe(false)
    expect(isOpenEndedRun({ quantity: "" })).toBe(false)
  })

  it("is FALSE when the row never fetched the field at all", () => {
    // 🔴 The dangerous spelling. `run.quantity == null` would read every row of
    // a query that forgot `quantity` as open-ended — a guard that silently
    // allows everything. Absence of the field is absence of an answer.
    expect(isOpenEndedRun({ produced_quantity: 9 } as any)).toBe(false)
    expect(isOpenEndedRun({})).toBe(false)
    expect(isOpenEndedRun(null)).toBe(false)
    expect(isOpenEndedRun(undefined)).toBe(false)
  })

  it("still has no ceiling of its own — until it is short-closed", () => {
    expect(runBillableCeiling({ quantity: null })).toBeNull()
    expect(
      runBillableCeiling({
        quantity: null,
        produced_quantity: 4,
        short_closed_at: new Date("2026-08-31"),
      })
    ).toBe(4)
  })
})

describe("#3095 the ceiling closes once every ordered piece is accounted for", () => {
  it("ordered 10, made 8, rejected 2 → 8 (the rejects cannot be billed)", () => {
    expect(runBillableCeiling({ quantity: 10, produced_quantity: 8, rejected_quantity: 2 })).toBe(8)
  })
  it("ordered 10, made 8, nothing rejected → still 10 (2 may yet be made)", () => {
    expect(runBillableCeiling({ quantity: 10, produced_quantity: 8, rejected_quantity: 0 })).toBe(10)
  })
  it("made more than ordered → ordered", () => {
    expect(runBillableCeiling({ quantity: 10, produced_quantity: 12, rejected_quantity: 1 })).toBe(10)
  })
  it("nothing made → ordered, never a penalty", () => {
    expect(runBillableCeiling({ quantity: 10, produced_quantity: null, rejected_quantity: 10 })).toBe(10)
  })
})

describe("#3095 review — a recorded 0 made is an answer, not a blank", () => {
  it("ordered 10, made 0, rejected 10 → nothing billable", () => {
    expect(runBillableCeiling({ quantity: 10, produced_quantity: 0, rejected_quantity: 10 })).toBe(0)
  })
  it("ordered 10, made 0, nothing rejected → still 10 (they may yet be made)", () => {
    expect(runBillableCeiling({ quantity: 10, produced_quantity: 0, rejected_quantity: 0 })).toBe(10)
  })
})
