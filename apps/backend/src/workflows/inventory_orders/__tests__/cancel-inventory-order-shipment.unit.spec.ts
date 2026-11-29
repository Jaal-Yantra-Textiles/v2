const cancelShipment = jest.fn()
jest.mock("../../../modules/shipping-providers/resolver", () => ({
  isSupportedCarrier: () => true,
  resolveShippingProvider: jest.fn(async () => ({ cancelShipment })),
}))

import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import { cancelInventoryOrderShipment } from "../cancel-inventory-order-shipment"

const make = (metadata: any) => {
  const orderUpdates: any[] = []
  const services: Record<string, any> = {
    [ContainerRegistrationKeys.QUERY]: {
      graph: async () => ({
        data: [
          {
            id: "inv_1",
            metadata,
            inventory_shipments: [{ id: "s1", carrier: "dtdc", awb: "7X118428138", status: "created", metadata: null }],
          },
        ],
      }),
    },
    [FULLFILLED_ORDERS_MODULE]: { updateInventoryShipments: async () => undefined },
    [ORDER_INVENTORY_MODULE]: {
      updateInventoryOrders: async (o: any) => orderUpdates.push(o),
      createInventoryOrderActivities: async () => undefined,
    },
    [ContainerRegistrationKeys.LOGGER]: { warn: () => undefined },
  }
  return { container: { resolve: (k: string) => services[k] } as any, orderUpdates }
}

describe("cancelInventoryOrderShipment metadata mirror", () => {
  beforeEach(() => cancelShipment.mockReset().mockResolvedValue({ raw: { success: true } }))

  it("NULLS the mirror and tracking number (Medusa merges metadata, so delete would survive)", async () => {
    const t = make({ keep: 1, partner_tracking_number: "7X118428138", shipment: { awb: "7X118428138", carrier: "dtdc" } })
    await cancelInventoryOrderShipment(t.container, { orderId: "inv_1", shipmentId: "s1", reason: "test" })
    const meta = t.orderUpdates[0].metadata
    expect(meta).toHaveProperty("shipment", null)
    expect(meta).toHaveProperty("partner_tracking_number", null)
    expect(meta.keep).toBe(1)
    expect(meta.cancelled_shipments[0]).toMatchObject({ awb: "7X118428138", reason: "test" })
  })

  it("leaves a different shipment's mirror alone", async () => {
    const t = make({ partner_tracking_number: "OTHER", shipment: { awb: "OTHER" } })
    await cancelInventoryOrderShipment(t.container, { orderId: "inv_1", shipmentId: "s1" })
    expect(t.orderUpdates).toHaveLength(0)
  })
})
