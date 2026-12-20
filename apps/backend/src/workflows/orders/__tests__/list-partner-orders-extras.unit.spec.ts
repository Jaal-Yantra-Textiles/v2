jest.mock("../list-partner-orders", () => ({ listPartnerOrdersWorkflow: jest.fn() }))
jest.mock("../../../lib/work-orders/read-work-orders", () => ({
  listPartnerWorkOrderIds: jest.fn(),
  listWorkOrdersPage: jest.fn(),
  workOrderReadsEnabled: jest.fn(),
}))
jest.mock("../../../lib/design-thumbnail", () => ({ resolveDesignThumbnail: () => null }))
jest.mock("../../../lib/partner-order-extras", () => {
  const actual = jest.requireActual("../../../lib/partner-order-extras")
  return { ...actual, loadExtraOrderRows: jest.fn() }
})

import { listPartnerOrdersWorkflow } from "../list-partner-orders"
import {
  listPartnerWorkOrderIds,
  workOrderReadsEnabled,
} from "../../../lib/work-orders/read-work-orders"
import { loadExtraOrderRows } from "../../../lib/partner-order-extras"
import { listPartnerOrders } from "../list-partner-orders-dispatch"

const retail = (id: string, at: string) => ({ id, created_at: at })
const extra = (id: string, at: string, order_kind: string) => ({
  id,
  created_at: at,
  order_kind,
  title: id,
  display_id: null,
})

const input = (over: Record<string, any> = {}) => ({
  partnerId: "p1",
  salesChannelId: "sc1",
  kind: "all" as any,
  fields: [],
  baseFilters: {},
  order: { created_at: "DESC" as const },
  skip: 0,
  take: 2,
  extras: true,
  ...over,
})

describe("#2948 one Orders list: extra rows merged in", () => {
  const run = jest.fn()
  beforeEach(() => {
    jest.clearAllMocks()
    ;(workOrderReadsEnabled as jest.Mock).mockReturnValue(false)
    ;(listPartnerOrdersWorkflow as unknown as jest.Mock).mockReturnValue({ run })
    ;(listPartnerWorkOrderIds as jest.Mock).mockResolvedValue({ design: [], inventory: [] })
    run.mockResolvedValue({
      result: {
        orders: [retail("r_new", "2026-12-10"), retail("r_old", "2026-12-01")],
        count: 2,
      },
    })
    ;(loadExtraOrderRows as jest.Mock).mockResolvedValue([
      extra("ship_mid", "2026-12-05", "dropship"),
      extra("design_newest", "2026-12-20", "design_draft"),
    ])
  })

  it("kind=all pages across orders and extra rows by date, and counts both", async () => {
    const page1 = await listPartnerOrders({}, input())
    expect(page1.orders.map((o) => o.id)).toEqual(["design_newest", "r_new"])
    expect(page1.count).toBe(4)
    expect(run).toHaveBeenCalledWith({
      input: expect.objectContaining({ skip: 0, take: 2 }),
    })
    expect((loadExtraOrderRows as jest.Mock).mock.calls[0][1].kinds).toEqual([
      "dropship",
      "incoming",
      "design_draft",
    ])

    const page2 = await listPartnerOrders({}, input({ skip: 2 }))
    expect(page2.orders.map((o) => o.id)).toEqual(["ship_mid", "r_old"])
    // the base list is read to skip + take, then cut
    expect(run).toHaveBeenLastCalledWith({
      input: expect.objectContaining({ skip: 0, take: 4 }),
    })
  })

  it("🔑 an app that does not ask for extras gets only numbered orders (old phones keep decoding)", async () => {
    const page = await listPartnerOrders({}, input({ extras: undefined, take: 10 }))
    expect(loadExtraOrderRows).not.toHaveBeenCalled()
    expect(page.orders.map((o: any) => o.id)).toEqual(["r_new", "r_old"])
  })

  it("ship_for_sellers lists only drop-ship rows and never reads orders", async () => {
    ;(loadExtraOrderRows as jest.Mock).mockResolvedValue([extra("s1", "2026-12-05", "dropship")])
    const page = await listPartnerOrders({}, input({ kind: "ship_for_sellers" }))
    expect(page).toMatchObject({ count: 1, orders: [{ id: "s1" }] })
    expect(run).not.toHaveBeenCalled()
    expect((loadExtraOrderRows as jest.Mock).mock.calls[0][1].kinds).toEqual(["dropship"])
  })

  it("a chosen status filter keeps the list to real orders", async () => {
    const page = await listPartnerOrders({}, input({ baseFilters: { status: "pending" } }))
    expect(loadExtraOrderRows).not.toHaveBeenCalled()
    expect(page.count).toBe(2)
  })

  it("retail and inventory lists hold no extra rows", async () => {
    await listPartnerOrders({}, input({ kind: "retail" }))
    await listPartnerOrders({}, input({ kind: "inventory" }))
    expect(loadExtraOrderRows).not.toHaveBeenCalled()
  })

  it("search narrows the extra rows too", async () => {
    const page = await listPartnerOrders({}, input({ take: 10, baseFilters: { q: "ship" } }))
    expect(page.orders.map((o) => o.id)).toContain("ship_mid")
    expect(page.orders.map((o) => o.id)).not.toContain("design_newest")
  })
})
