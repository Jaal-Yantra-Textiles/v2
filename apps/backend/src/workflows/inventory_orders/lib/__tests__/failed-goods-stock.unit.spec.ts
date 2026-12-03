import { openRemoval, planRemoval, stockActionForCheck } from "../failed-goods-stock"

describe("#2732 S1c failed goods leave the producer's stock", () => {
  const replace = { result: "failed", outcome: "replace" }
  const passed = { result: "passed", outcome: null }
  const partial = { result: "failed", outcome: "partial_credit" }

  it("a 'replace' takes the goods out once; any other decision puts them back", () => {
    expect(stockActionForCheck(replace, false)).toBe("take_out")
    expect(stockActionForCheck(replace, true)).toBe("none") // already out: never twice
    expect(stockActionForCheck(passed, true)).toBe("put_back")
    expect(stockActionForCheck(partial, true)).toBe("put_back") // goods kept with a credit
    expect(stockActionForCheck(passed, false)).toBe("none")
    expect(stockActionForCheck(partial, false)).toBe("none")
  })

  it("takes what was received, never more than is on the shelf", () => {
    const shelf = new Map([
      ["cloth", 4],
      ["yarn", 1],
    ])
    expect(
      planRemoval(
        [
          { inventory_item_id: "cloth", quantity: 2 },
          { inventory_item_id: "yarn", quantity: 3 },
          { inventory_item_id: "gone", quantity: 5 },
        ],
        shelf
      )
    ).toEqual([
      { inventory_item_id: "cloth", quantity: 2 },
      { inventory_item_id: "yarn", quantity: 1 },
    ])
  })

  it("adds up two lines of the same material and skips nothing-received", () => {
    expect(
      planRemoval(
        [
          { inventory_item_id: "cloth", quantity: 1.5 },
          { inventory_item_id: "cloth", quantity: 2 },
          { inventory_item_id: "yarn", quantity: 0 },
        ],
        new Map([
          ["cloth", 10],
          ["yarn", 10],
        ])
      )
    ).toEqual([{ inventory_item_id: "cloth", quantity: 3.5 }])
  })

  it("finds the removal still in force, ignoring one already put back", () => {
    const moves = (restored_at: string | null) => ({
      location_id: "sloc",
      removed: [{ inventory_item_id: "cloth", quantity: 2 }],
      restored_at,
    })
    expect(openRemoval([{ id: "c2", stock_moves: null }, { id: "c1", stock_moves: moves(null) }])?.check_id).toBe("c1")
    expect(openRemoval([{ id: "c1", stock_moves: moves("2026-12-03T00:00:00Z") }])).toBeNull()
    expect(openRemoval([])).toBeNull()
  })
})
