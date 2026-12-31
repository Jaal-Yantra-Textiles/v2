import { shortageMessage, shortageRows } from "../run-material-shortage"

const denim = { inventory_item_id: "iitem_denim", location_id: "sloc_meridian", planned_quantity: 4.3, title: "Handloom Indigo Denim" }
const names = { sloc_meridian: "Meridian Tailors Warehouse" }

describe("is the cloth issued to a run counted in", () => {
  it("the Meridian Tailors case: 4.3 m issued, nothing counted in", () => {
    const rows = shortageRows({ status: "sent_to_partner", allocation: [denim], availableByKey: {}, locationNames: names })
    expect(rows).toEqual([
      { inventory_item_id: "iitem_denim", title: "Handloom Indigo Denim", location_id: "sloc_meridian", location_name: "Meridian Tailors Warehouse", wanted: 4.3, available: 0, short: 4.3 },
    ])
  })

  it("is not short when the shelf holds enough, and short by the difference when it holds part", () => {
    expect(shortageRows({ status: "approved", allocation: [denim], availableByKey: { "iitem_denim@sloc_meridian": 4.3 } })).toEqual([])
    expect(shortageRows({ status: "approved", allocation: [denim], availableByKey: { "iitem_denim@sloc_meridian": 10 } })).toEqual([])
    expect(shortageRows({ status: "approved", allocation: [denim], availableByKey: { "iitem_denim@sloc_meridian": 3 } })[0]).toMatchObject({ available: 3, short: 1.3 })
  })

  it("stock at another location does not cover it", () => {
    expect(shortageRows({ status: "in_progress", allocation: [denim], availableByKey: { "iitem_denim@sloc_other": 50 } })).toHaveLength(1)
  })

  it("an oversold shelf reads as 0 available, never negative", () => {
    expect(shortageRows({ status: "approved", allocation: [denim], availableByKey: { "iitem_denim@sloc_meridian": -2 } })[0]).toMatchObject({ available: 0, short: 4.3 })
  })

  it("only while the run still needs its cloth", () => {
    for (const status of ["draft", "pending_review", "completed", "cancelled", null, undefined]) {
      expect(shortageRows({ status, allocation: [denim], availableByKey: {} })).toEqual([])
    }
    for (const status of ["approved", "sent_to_partner", "in_progress", "awaiting_reassignment"]) {
      expect(shortageRows({ status, allocation: [denim], availableByKey: {} })).toHaveLength(1)
    }
  })

  it("a line with no location or no quantity cannot be short; a line already used is done", () => {
    expect(shortageRows({ status: "approved", allocation: [{ ...denim, location_id: null }], availableByKey: {} })).toEqual([])
    expect(shortageRows({ status: "approved", allocation: [{ ...denim, planned_quantity: null }], availableByKey: {} })).toEqual([])
    expect(shortageRows({ status: "approved", allocation: [{ ...denim, planned_quantity: 0 }], availableByKey: {} })).toEqual([])
    expect(shortageRows({ status: "in_progress", allocation: [denim], availableByKey: {}, appliedKeys: ["iitem_denim@sloc_meridian"] })).toEqual([])
  })

  it("says it in one sentence, and points at the uncounted parcel", () => {
    const rows = shortageRows({ status: "sent_to_partner", allocation: [denim], availableByKey: {}, locationNames: names })
    expect(shortageMessage([], [])).toBeNull()
    expect(shortageMessage(rows, [])).toBe(
      "Stock is short for this run: 4.3 of Handloom Indigo Denim issued, 0 counted in at Meridian Tailors Warehouse. Nothing is on its way there in our books."
    )
    const parcel = { id: "inv_1", from: "Suryaloom", awaiting_quantity: 41, days: 3, delivered_by_courier: true }
    expect(shortageMessage(rows, [parcel])).toContain("A parcel for that location has arrived or been sent and not been counted in: count it in")
    expect(shortageMessage([...rows, { ...rows[0], title: "Twill" }], [parcel, parcel])).toContain("(and 1 more). 2 parcels for that location have")
  })
})
