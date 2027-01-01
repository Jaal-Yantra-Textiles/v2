import { describe, expect, it } from "vitest"

import { dropPayload, dropProblem, makerKey } from "./drop-picker"

const one = [{ id: "sloc_01FAKEA", name: "Example House", city: "Pune" }]
const two = [...one, { id: "sloc_01FAKEB", name: "Example Annexe", city: "Nashik" }]

describe("the drop choice a screen sends", () => {
  it("sends ids only, and a warehouse id only when there are several", () => {
    expect(dropPayload({ to: "own_warehouse", warehouse_id: "sloc_01FAKEA", maker: "" }, one)).toEqual({ to: "own_warehouse" })
    expect(dropPayload({ to: "own_warehouse", warehouse_id: "sloc_01FAKEB", maker: "" }, two)).toEqual({
      to: "own_warehouse",
      warehouse_id: "sloc_01FAKEB",
    })
    expect(dropPayload({ to: "later", warehouse_id: "sloc_01FAKEA", maker: "x|y" }, one)).toEqual({ to: "later" })
  })

  it("names the maker's job only when the job has started", () => {
    const working = makerKey({ maker_partner_id: "01FAKEMAKER", maker_name: "Example Stitchers", run_id: "prod_run_01FAKE", state: "working" })
    const waiting = makerKey({ maker_partner_id: "01FAKEMAKER", maker_name: "Example Stitchers", run_id: null, state: "not_started" })
    expect(dropPayload({ to: "maker", warehouse_id: "", maker: working }, one)).toEqual({
      to: "maker",
      maker_partner_id: "01FAKEMAKER",
      run_id: "prod_run_01FAKE",
    })
    expect(dropPayload({ to: "maker", warehouse_id: "", maker: waiting }, one)).toEqual({ to: "maker", maker_partner_id: "01FAKEMAKER" })
  })

  it("says in plain words what is still missing", () => {
    expect(dropProblem({ to: "own_warehouse", warehouse_id: "", maker: "" }, [], true)).toBe("Add your delivery address first.")
    expect(dropProblem({ to: "own_warehouse", warehouse_id: "", maker: "" }, two, true)).toBe("Choose which of your warehouses.")
    expect(dropProblem({ to: "own_warehouse", warehouse_id: "", maker: "" }, one, false)).toBeNull()
    expect(dropProblem({ to: "maker", warehouse_id: "", maker: "" }, one, true)).toBe("Choose the maker.")
    expect(dropProblem({ to: "maker", warehouse_id: "", maker: "" }, one, false)).toBe("Choose the design first.")
    expect(dropProblem({ to: "later", warehouse_id: "", maker: "" }, [], false)).toBe("Choose the design this fabric is for first.")
    expect(dropProblem({ to: "later", warehouse_id: "", maker: "" }, [], true)).toBeNull()
  })
})
