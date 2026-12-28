import { unmadeCredit } from "../estimate-run-cancel-credit"
import { HOUSE_WAIVER_BY, houseLedgerNet, houseLedgerTarget } from "../house-ledger"
import { productionJobState } from "../jyt-link-production"

describe("productionJobState (#3062 slice 4)", () => {
  const accepted = (job_state: string | null, extra: Record<string, unknown> = {}) => ({
    status: "closed",
    estimates: [
      { response_id: "r1", submitted_at: "x", accepted_at: "y", bill: job_state ? { id: "b", job_state, ...extra } : null },
      { response_id: "r2", submitted_at: null, accepted_at: null },
    ],
  })

  it("reads the makers' answers before one is accepted", () => {
    expect(productionJobState({ status: "open", estimates: [{ submitted_at: null }] })).toBe("asking_makers")
    expect(productionJobState({ status: "open", estimates: [{ submitted_at: "x" }] })).toBe("estimates_in")
    expect(productionJobState({ status: "closed", estimates: [{ submitted_at: "x" }] })).toBe("cancelled")
    expect(productionJobState(null)).toBe("asking_makers")
  })

  it("follows the accepted estimate's job", () => {
    expect(productionJobState(accepted(null))).toBe("awaiting_payment")
    expect(productionJobState(accepted("awaiting_payment"))).toBe("awaiting_payment")
    expect(productionJobState(accepted("with_maker"))).toBe("with_maker")
    expect(productionJobState(accepted("awaiting_check"))).toBe("awaiting_check")
    expect(productionJobState(accepted("rework"))).toBe("rework")
    expect(productionJobState(accepted("cancelled"))).toBe("cancelled")
  })

  it("after the check, the pieces' transfers decide shipped and received", () => {
    expect(productionJobState(accepted("checked"), [])).toBe("checked")
    expect(productionJobState(accepted("checked"), [{ status: "in_transit" }])).toBe("shipped")
    expect(productionJobState(accepted("checked"), [{ status: "delivered" }, { status: "cancelled" }])).toBe("received")
    expect(productionJobState(accepted("checked"), [{ status: "delivered" }, { status: "pending" }])).toBe("shipped")
    expect(productionJobState(accepted("checked"), [{ status: "cancelled" }])).toBe("checked")
  })
})

describe("houseLedgerTarget / houseLedgerNet (#3125 hardening)", () => {
  const H = { status: "waived", waived_by: HOUSE_WAIVER_BY, amount: 4800 }
  const bill = (status = "paid") => ({ status, total: 4800 })

  it("charges what the bill owes for work, capped at what was waived for the house", () => {
    expect(houseLedgerTarget(bill(), [H], [])).toBe(4800)
    expect(houseLedgerTarget(bill(), [{ ...H, amount: { numeric: 2400 } }], [])).toBe(2400)
    expect(houseLedgerTarget(bill(), [], [])).toBe(0)
    expect(houseLedgerTarget(bill(), [{ ...H, deleted_at: "x" }], [])).toBe(0)
  })

  it("owes less after a credit, nothing once cancelled, never below 0", () => {
    expect(houseLedgerTarget(bill(), [H], [{ kind: "credit", amount: 4800, status: "active" }])).toBe(0)
    expect(houseLedgerTarget(bill(), [H], [{ kind: "credit", amount: 1600, status: "active" }])).toBe(3200)
    expect(houseLedgerTarget(bill(), [H], [{ kind: "credit", amount: 1600, status: "cancelled" }])).toBe(4800)
    expect(houseLedgerTarget(bill("cancelled"), [H], [])).toBe(0)
    expect(houseLedgerTarget(bill(), [H], [{ kind: "credit", amount: 9000, status: "active" }])).toBe(0)
  })

  it("the ledger's net is the charges less the refunds", () => {
    expect(houseLedgerNet([])).toBe(0)
    expect(houseLedgerNet([{ amount: -4800 }])).toBe(4800)
    expect(houseLedgerNet([{ amount: -4800 }, { amount: 4800 }])).toBe(0)
    expect(houseLedgerNet([{ amount: { numeric: -2400 } }])).toBe(2400)
  })
})

describe("unmadeCredit — pay what was made", () => {
  it("credits the unmade share of the job", () => {
    expect(unmadeCredit(4800, 6, 0)).toBe(4800)
    expect(unmadeCredit(4800, 6, 2)).toBe(3200)
    expect(unmadeCredit(4800, 6, 6)).toBe(0)
    expect(unmadeCredit(4800, 6, 9)).toBe(0)
    expect(unmadeCredit(4800, null, 0)).toBe(4800)
    expect(unmadeCredit(4800, null, 1)).toBe(0)
    expect(unmadeCredit(0, 6, 0)).toBe(0)
  })
})
