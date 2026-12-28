/**
 * #2305 — Medusa's own admin order write routes refuse a work order.
 *
 * `POST /admin/orders/:id/cancel` on a work order cancels the mirror order and
 * skips the run / inventory-order writers: the order reads canceled, its runs
 * stay open, and payouts (which read the mirror) drop those runs.
 */
import fs from "fs"
import path from "path"
import { Modules } from "@medusajs/framework/utils"

import {
  ADMIN_CORE_ORDER_WRITE_ROUTES,
  ADMIN_WORK_ORDER_REFUSAL,
  refuseWorkOrder,
} from "../admin-work-order-guard"
import { isWorkOrder } from "../is-work-order"

type Rows = { work_order?: any[]; orders?: any[] }

const scopeWith = (rows: Rows, channel: { id: string } | null = { id: "sc_work" }) => {
  const graph = jest.fn(async ({ entity, filters }: any) => {
    if (entity === "work_order") {
      return { data: (rows.work_order ?? []).filter((w) => w.id === filters.id) }
    }
    if (entity === "orders") {
      return {
        data: (rows.orders ?? []).filter(
          (o) => o.id === filters.id && o.sales_channel_id === filters.sales_channel_id
        ),
      }
    }
    return { data: [] }
  })
  const listSalesChannels = jest.fn(async () => (channel ? [channel] : []))
  return {
    graph,
    scope: {
      resolve: (key: string) => (key === Modules.SALES_CHANNEL ? { listSalesChannels } : { graph }),
    } as any,
  }
}

const run = async (req: any, from: "param" | "body" = "param") => {
  let got: any = "not-called"
  await refuseWorkOrder(from)(req, {} as any, (e?: any) => {
    got = e
  })
  return got
}

describe("isWorkOrder", () => {
  it("is true for an id with a work_order row", async () => {
    const { scope } = scopeWith({ work_order: [{ id: "order_wo" }] })
    expect(await isWorkOrder("order_wo", scope)).toBe(true)
  })

  it("is true for a mirror in the work-orders channel with no work_order row", async () => {
    const { scope } = scopeWith({ orders: [{ id: "order_mirror", sales_channel_id: "sc_work" }] })
    expect(await isWorkOrder("order_mirror", scope)).toBe(true)
  })

  it("is false for a retail order, and for an empty id without reading anything", async () => {
    const { scope, graph } = scopeWith({ orders: [{ id: "order_retail", sales_channel_id: "sc_store" }] })
    expect(await isWorkOrder("order_retail", scope)).toBe(false)
    graph.mockClear()
    expect(await isWorkOrder("", scope)).toBe(false)
    expect(graph).not.toHaveBeenCalled()
  })
})

describe("refuseWorkOrder", () => {
  it("refuses a work order named by the :id param", async () => {
    const { scope } = scopeWith({ work_order: [{ id: "order_wo" }] })
    const err = await run({ params: { id: "order_wo" }, body: {}, scope })
    expect(err?.type).toBe("not_allowed")
    expect(err?.message).toBe(ADMIN_WORK_ORDER_REFUSAL)
    expect(err?.message).toMatch(/production run/i)
    expect(err?.message).toMatch(/inventory order/i)
  })

  it("lets a retail order through", async () => {
    const { scope } = scopeWith({ orders: [{ id: "order_retail", sales_channel_id: "sc_store" }] })
    expect(await run({ params: { id: "order_retail" }, body: {}, scope })).toBeUndefined()
  })

  it("reads the order id from the body for POST /admin/order-edits", async () => {
    const { scope } = scopeWith({ work_order: [{ id: "order_wo" }] })
    const err = await run({ params: {}, body: { order_id: "order_wo" }, scope }, "body")
    expect(err?.type).toBe("not_allowed")
    // A body with no order id is the route's own validation problem, not ours.
    expect(await run({ params: {}, body: {}, scope }, "body")).toBeUndefined()
  })

  it("does not take the order id from the body on a param route", async () => {
    // Adversarial: a retail :id with a work order's id smuggled in the body is
    // still a retail write, and the reverse must still be refused.
    const { scope } = scopeWith({
      work_order: [{ id: "order_wo" }],
      orders: [{ id: "order_retail", sales_channel_id: "sc_store" }],
    })
    expect(
      await run({ params: { id: "order_retail" }, body: { order_id: "order_wo" }, scope })
    ).toBeUndefined()
    const err = await run({ params: { id: "order_wo" }, body: { order_id: "order_retail" }, scope })
    expect(err?.type).toBe("not_allowed")
  })

  it("fails closed when the lookup throws", async () => {
    const scope: any = {
      resolve: () => ({
        graph: async () => {
          throw new Error("db down")
        },
      }),
    }
    const err = await run({ params: { id: "order_x" }, body: {}, scope })
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe("db down")
  })
})

describe("the guarded route list", () => {
  const backendRoot = path.resolve(__dirname, "../../../..")

  it("covers cancel, complete, fulfilment, transfer, credit and edit", () => {
    expect(ADMIN_CORE_ORDER_WRITE_ROUTES.map((r) => r.matcher).sort()).toEqual(
      [
        "/admin/order-edits",
        "/admin/orders/:id/cancel",
        "/admin/orders/:id/complete",
        "/admin/orders/:id/credit-lines",
        "/admin/orders/:id/fulfillments",
        "/admin/orders/:id/fulfillments/:fulfillment_id/cancel",
        "/admin/orders/:id/fulfillments/:fulfillment_id/mark-as-delivered",
        "/admin/orders/:id/fulfillments/:fulfillment_id/shipments",
        "/admin/orders/:id/transfer",
      ].sort()
    )
  })

  it("names only routes Medusa really serves (a typo guards nothing)", () => {
    const coreApi = path.dirname(require.resolve("@medusajs/medusa/package.json")) + "/dist/api"
    for (const { matcher } of ADMIN_CORE_ORDER_WRITE_ROUTES) {
      const dir = matcher.replace(/:([a-z_]+)/g, "[$1]")
      const file = path.join(coreApi, dir, "route.js")
      expect([matcher, fs.existsSync(file)]).toEqual([matcher, true])
      expect(fs.readFileSync(file, "utf8")).toMatch(/POST/)
    }
  })

  it("is registered in middlewares.ts as POST guards", () => {
    const src = fs.readFileSync(path.join(backendRoot, "src/api/middlewares.ts"), "utf8")
    expect(src).toMatch(
      /ADMIN_CORE_ORDER_WRITE_ROUTES\.map\(\(r\) => \(\{\s*matcher: r\.matcher,\s*method: "POST" as const,\s*middlewares: \[refuseWorkOrder\(r\.orderIdFrom\)\],/
    )
  })

  it("leaves the work-order actions themselves alone", () => {
    const guarded = ADMIN_CORE_ORDER_WRITE_ROUTES.map((r) => r.matcher).join("\n")
    expect(guarded).not.toMatch(/production-runs|inventory-orders|design-work-orders|send-to-partner/)
  })
})

describe("the decline is passed to the mirror (#2303)", () => {
  it("reassign-production-run mirrors with declined only for a decline", () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../../workflows/production-runs/reassign-production-run.ts"),
      "utf8"
    )
    expect(src).toMatch(/declined: input\.source === "decline"/)
    expect(src).toMatch(/mirrorUnifiedRunOrderStatusStep\(mirrorInput\)/)
  })
})
