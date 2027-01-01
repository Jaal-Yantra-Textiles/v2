import {
  materialKey,
  planRunMaterialReservations,
} from "../lib/run-material-reservations"

const SCARF = "iitem_scarf"
const BHARANI = "sloc_bharani"
const KEY = materialKey(SCARF, BHARANI)

const alloc = (over: Partial<{ planned_quantity: number | null; location_id: string | null }> = {}) => [
  {
    inventory_item_id: SCARF,
    planned_quantity: 5,
    location_id: BHARANI,
    ...over,
  },
]

const base = {
  status: "sent_to_partner",
  allocation: alloc(),
  existing: [],
  appliedKeys: new Set<string>(),
  availableByKey: { [KEY]: 10 },
}

describe("planRunMaterialReservations", () => {
  it("sets aside the allocated 5 of 10 scarves for a live run", () => {
    const plan = planRunMaterialReservations(base)
    expect(plan.create).toEqual([
      { inventory_item_id: SCARF, location_id: BHARANI, quantity: 5 },
    ])
    expect(plan.update).toEqual([])
    expect(plan.remove).toEqual([])
    expect(plan.short).toEqual([])
  })

  it("does nothing when the hold already matches (idempotent)", () => {
    const plan = planRunMaterialReservations({
      ...base,
      existing: [{ id: "res_1", inventory_item_id: SCARF, location_id: BHARANI, quantity: 5 }],
    })
    expect(plan.create).toEqual([])
    expect(plan.update).toEqual([])
    expect(plan.remove).toEqual([])
  })

  it.each(["completed", "cancelled", "draft", "pending_review"])(
    "releases the hold when the run is %s",
    (status) => {
      const plan = planRunMaterialReservations({
        ...base,
        status,
        existing: [{ id: "res_1", inventory_item_id: SCARF, location_id: BHARANI, quantity: 5 }],
      })
      expect(plan.create).toEqual([])
      expect(plan.remove.map((r) => r.id)).toEqual(["res_1"])
    }
  )

  it("keeps holding while the run waits for a new partner", () => {
    const plan = planRunMaterialReservations({ ...base, status: "awaiting_reassignment" })
    expect(plan.create).toHaveLength(1)
  })

  it("releases once the consumption came off stock at that shelf, so nothing counts twice", () => {
    const plan = planRunMaterialReservations({
      ...base,
      appliedKeys: new Set([KEY]),
      existing: [{ id: "res_1", inventory_item_id: SCARF, location_id: BHARANI, quantity: 5 }],
    })
    expect(plan.remove.map((r) => r.id)).toEqual(["res_1"])
    expect(plan.create).toEqual([])
  })

  it("does not release for consumption applied at a DIFFERENT shelf", () => {
    const plan = planRunMaterialReservations({
      ...base,
      appliedKeys: new Set([materialKey(SCARF, "sloc_elsewhere")]),
    })
    expect(plan.create).toHaveLength(1)
  })

  it("holds what is free and reports the shortfall when over-allocated", () => {
    const plan = planRunMaterialReservations({ ...base, availableByKey: { [KEY]: 3 } })
    expect(plan.create).toEqual([
      { inventory_item_id: SCARF, location_id: BHARANI, quantity: 3 },
    ])
    expect(plan.short).toEqual([
      { inventory_item_id: SCARF, location_id: BHARANI, planned: 5, held: 3 },
    ])
  })

  it("holds nothing (and says so) where the item has no stock level", () => {
    const plan = planRunMaterialReservations({ ...base, availableByKey: {} })
    expect(plan.create).toEqual([])
    expect(plan.short).toHaveLength(1)
  })

  it("resizes its own hold when the planned quantity changes", () => {
    const plan = planRunMaterialReservations({
      ...base,
      allocation: alloc({ planned_quantity: 7 }),
      existing: [{ id: "res_1", inventory_item_id: SCARF, location_id: BHARANI, quantity: 5 }],
    })
    expect(plan.update).toEqual([{ id: "res_1", quantity: 7, was: 5 }])
  })

  it("skips rows with no location or no quantity rather than guessing a shelf", () => {
    const noLoc = planRunMaterialReservations({ ...base, allocation: alloc({ location_id: null }) })
    expect(noLoc.create).toEqual([])
    expect(noLoc.skipped[0].reason).toMatch(/no location/)

    const noQty = planRunMaterialReservations({ ...base, allocation: alloc({ planned_quantity: null }) })
    expect(noQty.create).toEqual([])
    expect(noQty.skipped[0].reason).toMatch(/no planned quantity/)
  })

  it("releases a hold for an item dropped from the allocation, and duplicate holds", () => {
    const plan = planRunMaterialReservations({
      ...base,
      existing: [
        { id: "res_1", inventory_item_id: SCARF, location_id: BHARANI, quantity: 5 },
        { id: "res_dup", inventory_item_id: SCARF, location_id: BHARANI, quantity: 5 },
        { id: "res_old", inventory_item_id: "iitem_dye", location_id: BHARANI, quantity: 2 },
      ],
    })
    expect(plan.remove.map((r) => r.id).sort()).toEqual(["res_dup", "res_old"])
    expect(plan.update).toEqual([])
  })
})
