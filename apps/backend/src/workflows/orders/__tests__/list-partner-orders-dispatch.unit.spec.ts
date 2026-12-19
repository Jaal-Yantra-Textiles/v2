jest.mock("../list-partner-orders", () => ({ listPartnerOrdersWorkflow: jest.fn() }))
jest.mock("../../../lib/work-orders/read-work-orders", () => ({
  listPartnerWorkOrderIds: jest.fn(),
  listWorkOrdersPage: jest.fn(),
  workOrderReadsEnabled: jest.fn(),
}))

import { mergeByOrder, tagOrderKinds } from "../list-partner-orders-dispatch"

/** #2264 — kind=all merges retail (core) and work orders (work_order). */
describe("mergeByOrder", () => {
  const rows = [
    { id: "retail_old", created_at: "2026-09-01T00:00:00Z", display_id: 3 },
    { id: "wo_new", created_at: "2026-09-20T00:00:00Z", display_id: 1 },
    { id: "retail_mid", created_at: "2026-09-10T00:00:00Z", display_id: 2 },
  ]

  it("newest first by default, across both sources", () => {
    expect(mergeByOrder(rows, undefined).map((r) => r.id)).toEqual([
      "wo_new",
      "retail_mid",
      "retail_old",
    ])
  })

  it("honours the requested key and direction", () => {
    expect(mergeByOrder(rows, { display_id: "ASC" }).map((r) => r.id)).toEqual([
      "wo_new",
      "retail_mid",
      "retail_old",
    ])
  })

  it("puts rows missing the key last, and breaks ties by id", () => {
    const out = mergeByOrder(
      [{ id: "b", display_id: 1 }, { id: "a", display_id: 1 }, { id: "z" }],
      { display_id: "DESC" }
    )
    expect(out.map((r) => r.id)).toEqual(["a", "b", "z"])
  })
})

/** The apps' one Orders list (kind=all) labels and filters rows by order_kind. */
describe("tagOrderKinds", () => {
  const ids = { design: ["wo_d"], inventory: ["wo_i"] }
  const rows = [{ id: "order_sale" }, { id: "wo_d" }, { id: "wo_i" }]

  it("on kind=all, names each row from the partner's work-order ids", () => {
    expect(tagOrderKinds(rows, "all", ids).map((r) => r.order_kind)).toEqual([
      "retail",
      "design",
      "inventory",
    ])
  })

  it("on a single kind, every row is that kind", () => {
    expect(
      tagOrderKinds(rows, "design", { design: [], inventory: [] }).map((r) => r.order_kind)
    ).toEqual(["design", "design", "design"])
  })

  it("keeps every other field", () => {
    expect(tagOrderKinds([{ id: "x", total: 5 }], "retail", ids)[0]).toEqual({
      id: "x",
      total: 5,
      order_kind: "retail",
    })
  })
})
