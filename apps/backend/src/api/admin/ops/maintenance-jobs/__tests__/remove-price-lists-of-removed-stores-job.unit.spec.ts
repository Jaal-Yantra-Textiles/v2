const runWorkflow = jest.fn()
const workflowFactory = jest.fn((_container?: any) => ({ run: runWorkflow }))

jest.mock("@medusajs/medusa/core-flows", () => ({
  deletePriceListsWorkflow: (container: any) => workflowFactory(container),
}))

import {
  BATCH_SIZE,
  SELECT_SQL,
  removePriceListsOfRemovedStoresJob,
} from "../remove-price-lists-of-removed-stores-job"

/**
 * The job reads with one SQL statement and removes only through Medusa's
 * workflow, so the fake connection records every statement and the fake
 * workflow records every batch of ids.
 */
const makeContainer = (rows: any[]) => {
  const calls: string[] = []
  const raw = jest.fn(async (sql: string) => {
    calls.push(sql.replace(/\s+/g, " ").trim())
    return { rows }
  })
  return { calls, raw, container: { resolve: () => ({ raw }) } as any }
}

const lists = (n: number, store = "store_gone", name = "Gone Shop", prices = 0) =>
  Array.from({ length: n }, (_, i) => ({
    price_list_id: `plist_${store}_${String(i).padStart(4, "0")}`,
    store_id: store,
    store_name: name,
    prices,
  }))

const flat = SELECT_SQL.replace(/\s+/g, " ").trim()

beforeEach(() => {
  runWorkflow.mockReset()
  runWorkflow.mockResolvedValue({ result: undefined })
  workflowFactory.mockClear()
})

describe("remove-price-lists-of-removed-stores", () => {
  it("a preview writes nothing and reports one row per removed store", async () => {
    const rows = [...lists(5), ...lists(2, "store_old", "Old Shop", 3)]
    const { calls, container } = makeContainer(rows)
    const res = await removePriceListsOfRemovedStoresJob.run(container, { dry_run: true, params: {} })

    expect(workflowFactory).not.toHaveBeenCalled()
    expect(runWorkflow).not.toHaveBeenCalled()
    expect(calls).toHaveLength(1)
    expect(calls[0].startsWith("select")).toBe(true)
    expect(calls[0]).not.toMatch(/\b(update|delete|insert)\b/)

    expect(res.applied).toBe(false)
    expect(res.changes).toHaveLength(2)
    expect(res.changes[0]).toMatchObject({
      id: "store_gone",
      before: "5 price lists, 0 holding prices",
    })
    expect(res.changes[0].note).toContain('"Gone Shop"')
    expect(res.changes[1]).toMatchObject({
      id: "store_old",
      before: "2 price lists, 2 holding prices",
    })
    expect(res.summary).toContain("7 price lists of 2 removed store(s), 2 of them holding prices, would be removed")
    expect(res.summary).toContain("Not touched")
  })

  it("selects only lists of a removed store, and never one linked to a store that still exists", () => {
    // not deleted itself
    expect(flat).toContain("where pl.deleted_at is null")
    // an inner join on the link: a list with no link row cannot be selected
    expect(flat).toContain("join store_store_pricing_price_list l on l.price_list_id = pl.id")
    // the store it points at is removed
    expect(flat).toContain("and s.deleted_at is not null")
    // no link row at all to a live store
    expect(flat).toContain(
      "and not exists ( select 1 from store_store_pricing_price_list live_link join store live_store on live_store.id = live_link.store_id where live_link.price_list_id = pl.id and live_store.deleted_at is null )"
    )
    // the removed store's link row is itself soft-deleted: link rows must be
    // read whatever their deleted_at is
    expect(flat).not.toMatch(/\bl\.deleted_at\b/)
    expect(flat).not.toMatch(/live_link\.deleted_at/)
    // only live prices count
    expect(flat).toContain("where p.price_list_id = pl.id and p.deleted_at is null")
  })

  it("passes the workflow exactly the selected ids, 450 → 3 batches in order", async () => {
    const rows = lists(450)
    const { calls, container } = makeContainer(rows)
    const res = await removePriceListsOfRemovedStoresJob.run(container, { dry_run: false, params: {} })

    expect(BATCH_SIZE).toBe(200)
    expect(runWorkflow).toHaveBeenCalledTimes(3)
    const sent = runWorkflow.mock.calls.map((c) => c[0].input.ids)
    expect(sent.map((b) => b.length)).toEqual([200, 200, 50])
    expect(sent.flat()).toEqual(rows.map((r) => r.price_list_id))
    expect(workflowFactory).toHaveBeenCalledWith(container)
    // the job itself writes no SQL
    expect(calls).toHaveLength(1)

    expect(res.applied).toBe(true)
    expect(res.errors).toBeUndefined()
    expect(res.summary).toContain("450 price lists of 1 removed store(s) were removed")
    expect(res.summary).toContain("none remain")
  })

  it("a failing batch stops the run and reports what is left", async () => {
    runWorkflow
      .mockResolvedValueOnce({ result: undefined })
      .mockRejectedValueOnce(new Error("lock timeout"))
    const { container } = makeContainer(lists(450))
    const res = await removePriceListsOfRemovedStoresJob.run(container, { dry_run: false, params: {} })

    expect(runWorkflow).toHaveBeenCalledTimes(2)
    expect(res.applied).toBe(true)
    expect(res.summary).toContain("200 of 450 price lists were removed, 250 remain")
    expect(res.errors).toHaveLength(1)
    expect(res.errors![0].message).toBe("lock timeout")
    expect(res.errors![0].id).toContain("batch 2")
  })

  it("the first batch failing removes nothing", async () => {
    runWorkflow.mockRejectedValueOnce(new Error("boom"))
    const { container } = makeContainer(lists(10))
    const res = await removePriceListsOfRemovedStoresJob.run(container, { dry_run: false, params: {} })
    expect(runWorkflow).toHaveBeenCalledTimes(1)
    expect(res.applied).toBe(false)
    expect(res.summary).toContain("0 of 10 price lists were removed, 10 remain")
  })

  it("nothing left behind, nothing removed", async () => {
    const { container } = makeContainer([])
    const res = await removePriceListsOfRemovedStoresJob.run(container, { dry_run: false, params: {} })
    expect(runWorkflow).not.toHaveBeenCalled()
    expect(res.applied).toBe(false)
    expect(res.changes).toHaveLength(0)
    expect(res.summary).toContain("No price list is left behind")
  })
})
