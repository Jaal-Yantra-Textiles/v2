import { openSiblingStages, runNoticeKey } from "../run-completed-customer-notice"

describe("runNoticeKey", () => {
  it("keys by the order line, so stages of one line share one email", () => {
    expect(runNoticeKey({ id: "r2", order_line_item_id: "ordli_1", parent_run_id: "p1" })).toBe("line:ordli_1")
  })
  it("falls back to the root run without an order", () => {
    expect(runNoticeKey({ id: "r2", parent_run_id: "p1" })).toBe("run:p1")
    expect(runNoticeKey({ id: "r2" })).toBe("run:r2")
  })
})

describe("openSiblingStages", () => {
  // Sreeni's trouser, 2026-12-19: one parent, one stitching child.
  it("a lone child whose parent is still open is NOT held back by its parent", () => {
    const child = { id: "c1", parent_run_id: "p1", order_line_item_id: "ordli_1" }
    const runs = [
      { id: "p1", status: "in_progress", parent_run_id: null, order_line_item_id: "ordli_1" },
      { ...child, status: "completed" },
    ]
    expect(openSiblingStages(child, runs)).toEqual([])
  })

  it("an open second stage on the same order line holds the email", () => {
    const embroidery = { id: "c1", parent_run_id: "p1", order_line_item_id: "ordli_1" }
    const runs = [
      { id: "p1", status: "in_progress", parent_run_id: null, order_line_item_id: "ordli_1" },
      { ...embroidery, status: "completed" },
      { id: "c2", status: "approved", parent_run_id: "p1", order_line_item_id: "ordli_1" },
    ]
    expect(openSiblingStages(embroidery, runs)).toEqual(["c2"])
  })

  it("a stage under ANOTHER parent for the same line still counts (#2306)", () => {
    const run = { id: "c1", parent_run_id: "p1", order_line_item_id: "ordli_1" }
    const runs = [
      { ...run, status: "completed" },
      { id: "p2", status: "in_progress", parent_run_id: null, order_line_item_id: "ordli_1" },
      { id: "c9", status: "in_progress", parent_run_id: "p2", order_line_item_id: "ordli_1" },
    ]
    expect(openSiblingStages(run, runs)).toEqual(["c9"])
  })

  it("cancelled stages and other order lines do not hold it", () => {
    const run = { id: "c1", parent_run_id: "p1", order_line_item_id: "ordli_1" }
    const runs = [
      { ...run, status: "completed" },
      { id: "c2", status: "cancelled", parent_run_id: "p1", order_line_item_id: "ordli_1" },
      { id: "x1", status: "in_progress", parent_run_id: null, order_line_item_id: "ordli_OTHER" },
    ]
    expect(openSiblingStages(run, runs)).toEqual([])
  })

  it("without an order, only siblings under the same parent count", () => {
    const run = { id: "c1", parent_run_id: "p1" }
    const runs = [
      { ...run, status: "completed" },
      { id: "c2", status: "in_progress", parent_run_id: "p1" },
      { id: "z1", status: "in_progress", parent_run_id: "p9" },
    ]
    expect(openSiblingStages(run, runs)).toEqual(["c2"])
  })
})
