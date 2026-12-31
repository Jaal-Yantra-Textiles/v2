import {
  loanBalances,
  loanHoldsByKey,
  planLoanReturns,
  type LoanRow,
} from "../lib/material-loan"
import { cancelRefusal } from "../material-transfer"
import {
  materialKey,
  planRunMaterialReservations,
} from "../../production-runs/lib/run-material-reservations"

const DYE = "iitem_dye"
const HOME = "sloc_dharamshala"
const BENCH = "sloc_bharani"
const KEY = materialKey(DYE, BENCH)

const loan = (over: Partial<LoanRow> = {}): LoanRow => ({
  id: "gtrf_1",
  inventory_item_id: DYE,
  from_location_id: HOME,
  to_location_id: BENCH,
  quantity: 10,
  received_quantity: 10,
  received_at: "2026-12-01T10:00:00Z",
  status: "delivered",
  return_to_origin: true,
  ...over,
})

describe("loanBalances", () => {
  it("leftover = received − what the run took off at that shelf", () => {
    const [b] = loanBalances([loan()], { [KEY]: 6 })
    expect(b).toMatchObject({ received: 10, used: 6, left: 4, origin_location_id: HOME })
  })

  it("never charges a loan more than it delivered — extra use came from stock already there", () => {
    const [b] = loanBalances([loan()], { [KEY]: 15 })
    expect(b).toMatchObject({ used: 10, left: 0 })
  })

  it("ignores use at a different shelf", () => {
    const [b] = loanBalances([loan()], { [materialKey(DYE, "sloc_other")]: 6 })
    expect(b.left).toBe(10)
  })

  it("charges use to the oldest loan first", () => {
    const balances = loanBalances(
      [
        loan({ id: "gtrf_new", received_at: "2026-12-02T00:00:00Z", received_quantity: 5 }),
        loan({ id: "gtrf_old", received_at: "2026-12-01T00:00:00Z", received_quantity: 5 }),
      ],
      { [KEY]: 7 }
    )
    const byId = Object.fromEntries(balances.map((b) => [b.loan_id, b]))
    expect(byId.gtrf_old.left).toBe(0)
    expect(byId.gtrf_new.left).toBe(3)
  })

  it.each(["in_transit", "draft", "cancelled"])(
    "a %s loan has nothing at the far end yet, so no balance",
    (status) => {
      expect(loanBalances([loan({ status })], {})).toEqual([])
    }
  )

  it("keeps decimals exact (metres of cloth)", () => {
    const [b] = loanBalances([loan({ received_quantity: 13.3 })], { [KEY]: 6.45 })
    expect(b.left).toBe(6.85)
  })
})

describe("planLoanReturns", () => {
  const balances = (left: number, over: Partial<LoanRow> = {}) =>
    loanBalances([loan(over)], { [KEY]: 10 - left })

  it.each(["sent_to_partner", "in_progress", "approved"])(
    "drafts nothing while the run is %s — it may still use the material",
    (runStatus) => {
      const plan = planLoanReturns({ runStatus, balances: balances(4), existingReturns: [] })
      expect(plan.create).toEqual([])
    }
  )

  it.each(["completed", "cancelled"])("drafts the leftover home when the run is %s", (runStatus) => {
    const plan = planLoanReturns({ runStatus, balances: balances(4), existingReturns: [] })
    expect(plan.create).toEqual([
      { loan_id: "gtrf_1", inventory_item_id: DYE, from_location_id: BENCH, to_location_id: HOME, quantity: 4 },
    ])
  })

  it("drafts nothing for a loan not marked to come back", () => {
    const plan = planLoanReturns({
      runStatus: "completed",
      balances: balances(4, { return_to_origin: false }),
      existingReturns: [],
    })
    expect(plan.create).toEqual([])
  })

  it("drafts nothing when it was all used", () => {
    const plan = planLoanReturns({ runStatus: "completed", balances: balances(0), existingReturns: [] })
    expect(plan.create).toEqual([])
  })

  it("is idempotent: an existing draft of the right size is left alone", () => {
    const plan = planLoanReturns({
      runStatus: "completed",
      balances: balances(4),
      existingReturns: [{ id: "gtrf_ret", returns_transfer_id: "gtrf_1", quantity: 4, status: "draft" }],
    })
    expect(plan).toEqual({ create: [], update: [], cancel: [] })
  })

  it("shrinks the draft when consumption lands after completion", () => {
    const plan = planLoanReturns({
      runStatus: "completed",
      balances: balances(4),
      existingReturns: [{ id: "gtrf_ret", returns_transfer_id: "gtrf_1", quantity: 10, status: "draft" }],
    })
    expect(plan.update).toEqual([{ id: "gtrf_ret", quantity: 4, was: 10 }])
  })

  it("cancels the draft when the late consumption used everything", () => {
    const plan = planLoanReturns({
      runStatus: "completed",
      balances: balances(0),
      existingReturns: [{ id: "gtrf_ret", returns_transfer_id: "gtrf_1", quantity: 10, status: "draft" }],
    })
    expect(plan.cancel.map((c) => c.id)).toEqual(["gtrf_ret"])
  })

  it.each(["in_transit", "delivered"])(
    "never touches a return that is already %s — somebody acted on it",
    (status) => {
      const plan = planLoanReturns({
        runStatus: "completed",
        balances: balances(2),
        existingReturns: [{ id: "gtrf_ret", returns_transfer_id: "gtrf_1", quantity: 4, status }],
      })
      expect(plan).toEqual({ create: [], update: [], cancel: [] })
    }
  )

  it("a cancelled return is final — the partner keeps the leftover, nothing is redrafted", () => {
    const plan = planLoanReturns({
      runStatus: "completed",
      balances: balances(4),
      existingReturns: [{ id: "gtrf_old", returns_transfer_id: "gtrf_1", quantity: 4, status: "cancelled" }],
    })
    expect(plan).toEqual({ create: [], update: [], cancel: [] })
  })
})

describe("material on loan is set aside for its run", () => {
  const base = {
    status: "in_progress",
    allocation: [],
    existing: [],
    appliedKeys: new Set<string>(),
    availableByKey: { [KEY]: 10 },
  }

  it("holds the unused part of a counted-in loan", () => {
    const holds = loanHoldsByKey(loanBalances([loan()], { [KEY]: 6 }))
    const plan = planRunMaterialReservations({ ...base, loanHoldsByKey: holds })
    expect(plan.create).toEqual([{ inventory_item_id: DYE, location_id: BENCH, quantity: 4 }])
  })

  it("an allocation and a loan for the same shelf are one hold (the larger), not two", () => {
    const plan = planRunMaterialReservations({
      ...base,
      allocation: [{ inventory_item_id: DYE, planned_quantity: 6, location_id: BENCH }],
      loanHoldsByKey: { [KEY]: 10 },
    })
    expect(plan.create).toEqual([{ inventory_item_id: DYE, location_id: BENCH, quantity: 10 }])
  })

  it("releases the loan hold when the run is completed (the return draft takes over)", () => {
    const plan = planRunMaterialReservations({
      ...base,
      status: "completed",
      loanHoldsByKey: { [KEY]: 4 },
      existing: [{ id: "res_1", inventory_item_id: DYE, location_id: BENCH, quantity: 4 }],
    })
    expect(plan.remove.map((r) => r.id)).toEqual(["res_1"])
  })
})

describe("cancelRefusal", () => {
  const mat = (status: string) => ({ status, inventory_item_id: DYE, production_run_id: null })
  it.each(["draft", "in_transit"])("allows cancelling a %s transfer — nothing has moved", (s) => {
    expect(cancelRefusal(mat(s), "gtrf_1")).toBeNull()
  })
  it("refuses a delivered transfer — its stock moved; send it back instead", () => {
    expect(cancelRefusal(mat("delivered"), "gtrf_1")).toMatch(/already counted in/)
  })
  it("refuses one already cancelled", () => {
    expect(cancelRefusal(mat("cancelled"), "gtrf_1")).toMatch(/already cancelled/)
  })
  it("refuses a run's output transfer", () => {
    expect(
      cancelRefusal({ status: "draft", inventory_item_id: null, production_run_id: "prod_run_1" }, "gtrf_1")
    ).toMatch(/not a material transfer/)
  })
  it("refuses a missing transfer", () => {
    expect(cancelRefusal(null, "gtrf_x")).toMatch(/not found/)
  })
})
