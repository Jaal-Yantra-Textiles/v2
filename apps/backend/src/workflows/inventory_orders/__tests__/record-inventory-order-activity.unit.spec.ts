import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import {
  buildInventoryOrderActivityRow,
  recordInventoryOrderActivity,
} from "../lib/record-inventory-order-activity"
import { activityRowProblems, expectValidActivityRow } from "./activity-row-contract"

const makeContainer = (create: (row: any) => any) => {
  const warn = jest.fn()
  const services: Record<string, any> = {
    [ORDER_INVENTORY_MODULE]: { createInventoryOrderActivities: jest.fn(create) },
    [ContainerRegistrationKeys.LOGGER]: { warn },
  }
  return { container: { resolve: (k: string) => services[k] }, warn, services }
}

describe("activity row contract (derived from the model)", () => {
  it("flags the exact row prod refused on 2026-11-29: no occurred_at", () => {
    // Shape the cancel workflow wrote for DTDC AWB 7X118428138.
    const prodRow = {
      inventory_order_id: "inv_order_01M8DGBJ81JBJ04C7A3ATPR0TV",
      activity_type: "lifecycle_event",
      kind: "shipment_cancelled",
      actor_type: "admin",
      actor_id: null,
      summary: "Shipment AWB 7X118428138 cancelled",
      payload: { awb: "7X118428138" },
    }
    expect(activityRowProblems(prodRow)).toEqual(["occurred_at is required"])
  })

  it("flags an enum value the DB check would refuse", () => {
    const row = buildInventoryOrderActivityRow({
      inventory_order_id: "inv_1",
      activity_type: "shipment" as any,
      kind: "x",
      actor_type: "carrier" as any,
    })
    expect(activityRowProblems(row)).toEqual([
      expect.stringMatching(/^activity_type="shipment" is not one of/),
      expect.stringMatching(/^actor_type="carrier" is not one of/),
    ])
  })
})

describe("recordInventoryOrderActivity", () => {
  it("always stamps occurred_at and fills nullable columns", async () => {
    const t = makeContainer(async () => ({ id: "inv_ord_act_1" }))
    const out = await recordInventoryOrderActivity(t.container, {
      inventory_order_id: "inv_1",
      activity_type: "lifecycle_event",
      kind: "shipment_cancelled",
      actor_type: "admin",
    })
    expect(out).toEqual({ recorded: true, error: null })
    const row = t.services[ORDER_INVENTORY_MODULE].createInventoryOrderActivities.mock.calls[0][0]
    expect(row.occurred_at).toBeInstanceOf(Date)
    expectValidActivityRow(row)
  })

  it("keeps a given occurred_at", () => {
    const at = new Date("2026-01-01T00:00:00Z")
    expect(
      buildInventoryOrderActivityRow({ inventory_order_id: "i", activity_type: "note", kind: "k", occurred_at: at }).occurred_at
    ).toBe(at)
  })

  it("never throws, and logs the real error message", async () => {
    const t = makeContainer(async () => {
      throw new Error("Value for InventoryOrderActivity.occurred_at is required, 'undefined' found")
    })
    const out = await recordInventoryOrderActivity(t.container, {
      inventory_order_id: "inv_1",
      activity_type: "lifecycle_event",
      kind: "shipment_created",
    })
    expect(out.recorded).toBe(false)
    expect(out.error).toMatch(/occurred_at is required/)
    expect(t.warn).toHaveBeenCalledWith(
      "[inventory-order-activity] shipment_created on inv_1 NOT recorded: Value for InventoryOrderActivity.occurred_at is required, 'undefined' found"
    )
  })
})
