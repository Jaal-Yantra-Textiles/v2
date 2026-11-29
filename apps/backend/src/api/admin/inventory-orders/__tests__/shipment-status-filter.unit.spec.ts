import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { FULLFILLED_ORDERS_MODULE } from "../../../../modules/fullfilled_orders"
import InventoryOrdersInventoryShipmentsLink from "../../../../links/inventory-orders-inventory-shipments"
import { listInventoryOrdersQuerySchema } from "../validators"
import {
  intersectOrderIdFilter,
  resolveOrderIdsByShipmentStatus,
} from "../shipment-status-filter"

const scope = (shipments: any[], links: any[]) => {
  const listInventoryShipments = jest.fn(async () => shipments)
  const graph = jest.fn(async () => ({ data: links }))
  const services: Record<string, any> = {
    [FULLFILLED_ORDERS_MODULE]: { listInventoryShipments },
    [ContainerRegistrationKeys.QUERY]: { graph },
  }
  return { scope: { resolve: (k: string) => services[k] }, listInventoryShipments, graph }
}

describe("resolveOrderIdsByShipmentStatus", () => {
  it("reads shipments by status, then distinct order ids from the link table", async () => {
    const t = scope(
      [{ id: "s1" }, { id: "s2" }, { id: "s3" }],
      [
        { inventory_orders_id: "inv_a", inventory_shipment_id: "s1" },
        { inventory_orders_id: "inv_a", inventory_shipment_id: "s2" },
        { inventory_orders_id: "inv_b", inventory_shipment_id: "s3" },
      ]
    )
    const ids = await resolveOrderIdsByShipmentStatus(t.scope, "booking_pending")
    expect(ids).toEqual(["inv_a", "inv_b"])
    expect(t.listInventoryShipments).toHaveBeenCalledWith({ status: "booking_pending" }, expect.objectContaining({ select: ["id"] }))
    expect(t.graph).toHaveBeenCalledWith(
      expect.objectContaining({
        entity: (InventoryOrdersInventoryShipmentsLink as any).entryPoint,
        filters: { inventory_shipment_id: ["s1", "s2", "s3"] },
      })
    )
  })

  it("skips the link read when no shipment has the status", async () => {
    const t = scope([], [])
    expect(await resolveOrderIdsByShipmentStatus(t.scope, "booking_pending")).toEqual([])
    expect(t.graph).not.toHaveBeenCalled()
  })

  it("intersects with an exact-id q", () => {
    expect(intersectOrderIdFilter(["a", "b"])).toEqual(["a", "b"])
    expect(intersectOrderIdFilter(["a", "b"], "b")).toEqual(["b"])
    expect(intersectOrderIdFilter(["a", "b"], "c")).toEqual([])
  })
})

describe("list query schema", () => {
  it("accepts shipment_status=booking_pending and refuses an unknown status", () => {
    expect(listInventoryOrdersQuerySchema.parse({ shipment_status: "booking_pending" }).shipment_status).toBe("booking_pending")
    expect(() => listInventoryOrdersQuerySchema.parse({ shipment_status: "lost" })).toThrow()
  })
})
