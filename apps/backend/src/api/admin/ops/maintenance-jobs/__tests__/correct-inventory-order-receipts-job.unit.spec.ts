import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../../../../modules/fullfilled_orders"
import { ORDER_INVENTORY_MODULE } from "../../../../../modules/inventory_orders"
import {
  parseLineTotals,
  planReceiptCorrection,
} from "../../../../../workflows/inventory_orders/lib/plan-receipt-correction"
import { correctInventoryOrderReceiptsJob } from "../correct-inventory-order-receipts-job"
import { getMaintenanceJob } from "../registry"

/**
 * A container that hands out ONLY what a receipt correction may touch. Asking
 * for anything else — the inventory service that moves stock, the event bus
 * that WhatsApps the partner, the workflow engine — throws, so "no stock, no
 * message" is asserted by construction rather than by absence of a call.
 */
const makeWorld = (seed?: { status?: string; metadata?: Record<string, unknown> }) => {
  const order: any = {
    id: "inv_order_1",
    status: seed?.status ?? "Delivered",
    metadata: seed?.metadata ?? {
      partner_delivered_lines: [{ order_line_id: "line_shirt", quantity: 3 }],
    },
    orderlines: [
      {
        id: "line_shirt",
        quantity: 3,
        price: 2000,
        material_name: "Tangaliya Shirt",
        inventory_items: [{ id: "iitem_shirt" }],
        line_fulfillments: [{ id: "lf_1", quantity_delta: 1 }],
      },
      {
        id: "line_suit",
        quantity: 1,
        price: 3800,
        material_name: "Dress Suit",
        inventory_items: [{ id: "iitem_suit" }],
        line_fulfillments: [{ id: "lf_2", quantity_delta: 1 }],
      },
    ],
  }
  const stock = [{ inventory_item_id: "iitem_shirt", location_id: "sloc_1", stocked_quantity: 3 }]
  const stockBefore = JSON.stringify(stock)
  const created: any[] = []
  const links: any[] = []
  const sql: Array<{ text: string; args: any[] }> = []
  const activities: any[] = []
  const resolved: string[] = []

  const allowed: Record<string, any> = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters }: any) => {
        if (entity === "inventory_level") return { data: stock }
        if (entity !== "inventory_orders") throw new Error(`unexpected entity ${entity}`)
        return { data: (filters?.id || []).includes(order.id) ? [order] : [] }
      },
    },
    [ContainerRegistrationKeys.LOGGER]: { warn: () => undefined, info: () => undefined },
    [ContainerRegistrationKeys.LINK]: {
      create: async (defs: any[]) => {
        links.push(...defs)
        const lineId = defs[0][ORDER_INVENTORY_MODULE].inventory_order_line_id
        const rowId = defs[0][FULLFILLED_ORDERS_MODULE].line_fulfillment_id
        const row = created.find((r) => r.id === rowId)
        order.orderlines.find((l: any) => l.id === lineId).line_fulfillments.push(row)
      },
    },
    [ContainerRegistrationKeys.PG_CONNECTION]: {
      raw: async (text: string, args: any[]) => {
        sql.push({ text, args })
        if (args[2] !== order.status) return { rows: [] }
        order.metadata = JSON.parse(args[0])
        return { rows: [{ id: order.id }] }
      },
    },
    [FULLFILLED_ORDERS_MODULE]: {
      createLine_fulfillments: async (data: any) => {
        const row = { id: `lf_new_${created.length + 1}`, ...data }
        created.push(row)
        return row
      },
    },
    [ORDER_INVENTORY_MODULE]: {
      createInventoryOrderActivities: async (a: any) => {
        activities.push(a)
      },
    },
  }

  const container: any = {
    resolve: (key: string) => {
      resolved.push(key)
      if (!(key in allowed)) {
        throw new Error(`a receipt correction must not resolve "${key}"`)
      }
      return allowed[key]
    },
  }

  return { container, order, stock, stockBefore, created, links, sql, activities, resolved }
}

const run = (world: ReturnType<typeof makeWorld>, dry_run: boolean, params: Record<string, unknown>) =>
  correctInventoryOrderReceiptsJob.run(world.container, { dry_run, params } as any)

const NOTE = "Founder ruled 2026-12-29: 3 shirts sent by DTDC and counted"

describe("correct-inventory-order-receipts", () => {
  it("is registered", () => {
    expect(getMaintenanceJob("correct-inventory-order-receipts")).toBe(correctInventoryOrderReceiptsJob)
  })

  it("previews the correction with before/after, value and stock, and writes nothing", async () => {
    const w = makeWorld()
    const result = await run(w, true, { order_id: "inv_order_1", lines: "line_shirt=3", note: NOTE })

    expect(result.applied).toBe(false)
    expect(result.changes).toHaveLength(1)
    expect(result.changes[0]).toMatchObject({ id: "line_shirt", before: 1, after: 3 })
    expect(result.changes[0].note).toContain("correction row +2")
    expect(result.changes[0].note).toContain("+₹4,000")
    expect(result.changes[0].note).toContain("3 at sloc_1")
    expect(w.created).toHaveLength(0)
    expect(w.links).toHaveLength(0)
    expect(w.sql).toHaveLength(0)
    expect(w.activities).toHaveLength(0)
  })

  it("applies ONE correction row holding the delta, linked to the line and the order", async () => {
    const w = makeWorld()
    const result = await run(w, false, { order_id: "inv_order_1", lines: "line_shirt=3", note: NOTE })

    expect(result.applied).toBe(true)
    expect(result.errors).toBeUndefined()
    expect(w.created).toHaveLength(1)
    expect(w.created[0]).toMatchObject({ quantity_delta: 2, event_type: "correction", notes: NOTE })
    expect(w.links).toEqual([
      {
        [ORDER_INVENTORY_MODULE]: { inventory_order_line_id: "line_shirt" },
        [FULLFILLED_ORDERS_MODULE]: { line_fulfillment_id: "lf_new_1" },
      },
      {
        [ORDER_INVENTORY_MODULE]: { inventory_orders_id: "inv_order_1" },
        [FULLFILLED_ORDERS_MODULE]: { line_fulfillment_id: "lf_new_1" },
      },
    ])
    expect(w.activities).toHaveLength(1)
    expect(w.activities[0].kind).toBe("receipts_corrected")
  })

  it("leaves stock, status and the event bus alone", async () => {
    const w = makeWorld()
    await run(w, false, { order_id: "inv_order_1", lines: "line_shirt=3", sync_partner_record: true, note: NOTE })

    expect(JSON.stringify(w.stock)).toBe(w.stockBefore)
    expect(w.order.status).toBe("Delivered")
    // The container throws for anything else, so these are the only doors used.
    expect(new Set(w.resolved)).toEqual(
      new Set([
        ContainerRegistrationKeys.QUERY,
        ContainerRegistrationKeys.LINK,
        ContainerRegistrationKeys.PG_CONNECTION,
        ContainerRegistrationKeys.LOGGER,
        FULLFILLED_ORDERS_MODULE,
        ORDER_INVENTORY_MODULE,
      ])
    )
    for (const q of w.sql) expect(q.text).not.toMatch(/set\s+status/i)
  })

  it("writes nothing on a second run with the same totals", async () => {
    const w = makeWorld()
    await run(w, false, { order_id: "inv_order_1", lines: "line_shirt=3", note: NOTE })
    const again = await run(w, false, { order_id: "inv_order_1", lines: "line_shirt=3", note: NOTE })

    expect(again.applied).toBe(false)
    expect(again.changes).toHaveLength(0)
    expect(w.created).toHaveLength(1)
    expect(w.activities).toHaveLength(1)
  })

  it("refuses a line that belongs to another order, before writing anything", async () => {
    const w = makeWorld()
    await expect(
      run(w, false, { order_id: "inv_order_1", lines: "line_shirt=3,line_of_other_order=5", note: NOTE })
    ).rejects.toThrow(/does not belong to this order/)
    expect(w.created).toHaveLength(0)
  })

  it("refuses a negative total, a missing note, a cancelled order and an unknown order", async () => {
    await expect(run(makeWorld(), false, { order_id: "inv_order_1", lines: "line_shirt=-1", note: NOTE })).rejects.toThrow(/cannot be negative/)
    await expect(run(makeWorld(), false, { order_id: "inv_order_1", lines: "line_shirt=3" })).rejects.toThrow()
    await expect(run(makeWorld({ status: "Cancelled" }), false, { order_id: "inv_order_1", lines: "line_shirt=3", note: NOTE })).rejects.toThrow(/cancelled/)
    await expect(run(makeWorld(), false, { order_id: "inv_order_nope", lines: "line_shirt=3", note: NOTE })).rejects.toThrow(/not found/)
  })

  it("can lower a total with a negative correction row", async () => {
    const w = makeWorld()
    await run(w, false, { order_id: "inv_order_1", lines: "line_shirt=0", note: NOTE })
    expect(w.created[0].quantity_delta).toBe(-1)
  })

  it("syncs the partner record to the receipt totals with no line change, and only once", async () => {
    const w = makeWorld({
      status: "Partial",
      metadata: { partner_delivered_lines: [{ order_line_id: "line_suit", quantity: 1 }], reversal_note: "kept" },
    })
    const first = await run(w, false, { order_id: "inv_order_1", sync_partner_record: "true", note: NOTE })

    expect(first.applied).toBe(true)
    expect(w.created).toHaveLength(0)
    expect(w.order.metadata.partner_delivered_lines).toEqual([
      { order_line_id: "line_shirt", quantity: 1 },
      { order_line_id: "line_suit", quantity: 1 },
    ])
    expect(w.order.metadata.reversal_note).toBe("kept")
    expect(w.order.status).toBe("Partial")

    const second = await run(w, false, { order_id: "inv_order_1", sync_partner_record: "true", note: NOTE })
    expect(second.applied).toBe(false)
    expect(w.sql).toHaveLength(1)
  })

  it("does not write the partner record when the status moved underneath it", async () => {
    const w = makeWorld({ status: "Partial", metadata: {} })
    const pg = w.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const original = pg.raw
    pg.raw = async (text: string, args: any[]) => original(text, [args[0], args[1], "Shipped"])
    const result = await run(w, false, { order_id: "inv_order_1", sync_partner_record: true, note: NOTE })
    expect(result.errors?.[0].message).toMatch(/status moved/)
    expect(w.order.metadata.partner_delivered_lines).toBeUndefined()
  })
})

describe("planReceiptCorrection / parseLineTotals", () => {
  it("parses totals and refuses malformed or repeated pairs", () => {
    expect(parseLineTotals("a=3, b=32.5")).toEqual({ a: 3, b: 32.5 })
    expect(parseLineTotals(undefined)).toEqual({})
    expect(() => parseLineTotals("a")).toThrow()
    expect(() => parseLineTotals("a=x")).toThrow()
    expect(() => parseLineTotals("a=1,a=2")).toThrow(/twice/)
  })

  it("writes rows for a line with no receipts at all (the pre-receipt era)", () => {
    const plan = planReceiptCorrection({
      orderlines: [
        { id: "linen", quantity: 30, price: 560, line_fulfillments: [] },
        { id: "silk", quantity: 32, price: 680, line_fulfillments: [null as any] },
      ],
      metadata: {},
      totals: { linen: 30, silk: 32 },
      sync_partner_record: false,
    })
    expect(plan.ok && plan.corrections.map((c) => c.delta)).toEqual([30, 32])
    expect(plan.ok && plan.value_change).toBe(38560)
  })

  it("does nothing when asked for nothing", () => {
    const plan = planReceiptCorrection({ orderlines: [], metadata: {}, totals: {}, sync_partner_record: false })
    expect(plan.ok).toBe(false)
  })

  it("treats a float-noise difference as no change", () => {
    const plan = planReceiptCorrection({
      orderlines: [{ id: "l", quantity: 12, price: 10, line_fulfillments: [{ quantity_delta: 0.1 }, { quantity_delta: 0.2 }] }],
      metadata: {},
      totals: { l: 0.3 },
      sync_partner_record: false,
    })
    expect(plan.ok && plan.corrections).toEqual([])
    expect(plan.ok && plan.unchanged).toEqual(["l"])
  })
})
