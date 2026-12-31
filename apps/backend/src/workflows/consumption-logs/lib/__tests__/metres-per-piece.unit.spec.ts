import { piecesOfRun, usedPerPiece } from "../metres-per-piece"

const runs = new Map([
  ["ten", { status: "completed", quantity: 12, produced_quantity: 10 }],
  ["three", { status: "in_progress", quantity: 3, produced_quantity: 1 }],
  ["one", { status: "completed", quantity: 1, produced_quantity: 1 }],
  ["another_one", { status: "completed", quantity: 1, produced_quantity: null }],
  ["four", { status: "completed", quantity: 4, produced_quantity: 4 }],
  ["stopped", { status: "cancelled", quantity: 5, produced_quantity: 0 }],
])
const log = (quantity: number, quantity_basis: any, production_run_id: string | null) => ({ inventory_item_id: "cloth", quantity, quantity_basis, production_run_id })
const cloth = (logs: any[], plan?: number) => usedPerPiece(logs, runs, plan ? { cloth: plan } : {}).get("cloth")

describe("what one piece used", () => {
  it("divides a run's total by the pieces made, or ordered while it is not completed", () => {
    expect(cloth([log(15, "total", "ten")], 1.5)).toEqual({ quantity: 1.5, exact: true })
    expect(cloth([log(6, "total", "three")], 2)).toEqual({ quantity: 2, exact: true })
    expect(piecesOfRun({ status: "completed", quantity: 12, produced_quantity: 0 })).toBe(12)
  })

  it("takes a figure for one piece as it is, whatever the run", () => {
    expect(cloth([log(2.15, "per_piece", "ten")])).toEqual({ quantity: 2.15, exact: true })
    expect(cloth([log(2.15, "per_piece", null)])).toEqual({ quantity: 2.15, exact: true })
  })

  it("never adds runs up: total used by total pieces, a run's own logs first", () => {
    expect(cloth([log(1.5, "total", "one"), log(1.5, "total", "another_one")])).toEqual({ quantity: 1.5, exact: true })
    expect(cloth([log(1, "total", "one"), log(0.5, "total", "one")])?.quantity).toBe(1.5)
    // 20 m for 10 and 3 m for 1: 23 / 11, not 5 and not the plain average 2.5.
    expect(cloth([log(12, "total", "ten"), log(8, "total", "ten"), log(3, "per_piece", "one")], 1)?.quantity).toBeCloseTo(23 / 11, 5)
  })

  it("does not guess what a log without a basis or a run says", () => {
    for (const l of [log(6, null, "ten"), log(6, "total", null), log(6, "total", "gone"), log(6, "total", "stopped")]) {
      expect(cloth([l], 2)).toEqual({ quantity: 2, exact: false, doubt: "basis_unknown", logged: 6 })
      expect(cloth([l])).toEqual({ quantity: 6, exact: false, doubt: "basis_unknown" })
    }
    // On a run of one piece both readings are the same.
    expect(cloth([log(2.5, null, "one")], 2)).toEqual({ quantity: 2.5, exact: true })
    // An unclear log beside a clear one: the clear one counts, but it is not exact.
    expect(cloth([log(15, "total", "ten"), log(2, null, "ten")], 1.5)).toEqual({ quantity: 1.5, exact: false, doubt: "basis_unknown" })
  })

  it("never makes a piece cheaper than planned because of a total", () => {
    // 2 m "total" on a run of 4 shirts is one shirt's cloth, not half a metre each.
    expect(cloth([log(2, "total", "four")], 2)).toEqual({ quantity: 2, exact: false, doubt: "below_planned", logged: 0.5 })
    expect(cloth([log(2, "total", "four")])).toEqual({ quantity: 0.5, exact: false, doubt: "no_plan" })
    // Measured for one piece and less than planned is simply what it took.
    expect(cloth([log(1.8, "per_piece", "four")], 2)).toEqual({ quantity: 1.8, exact: true })
  })

  it("keeps items apart and leaves out what no log is about", () => {
    const out = usedPerPiece([log(15, "total", "ten"), { inventory_item_id: "lining", quantity: 1, quantity_basis: "per_piece" }, { inventory_item_id: null, quantity: 9 }, { inventory_item_id: "zip", quantity: 0 }], runs)
    expect([...out.keys()]).toEqual(["cloth", "lining"])
  })
})
