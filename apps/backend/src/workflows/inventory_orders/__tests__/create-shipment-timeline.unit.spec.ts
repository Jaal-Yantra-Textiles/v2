import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"

const createShipment = jest.fn()
jest.mock("../../../modules/shipping-providers/resolver", () => ({
  resolveShippingProvider: jest.fn(async () => ({ createShipment })),
}))
jest.mock("../../../modules/shipping-providers/seller-tax-id", () => ({
  resolvePlatformTaxIdForCountry: jest.fn(async () => undefined),
}))

import { createInventoryOrderShipment } from "../create-inventory-order-shipment"
import { ORDER_INVENTORY_MODULE } from "../../../modules/inventory_orders"
import { FULLFILLED_ORDERS_MODULE } from "../../../modules/fullfilled_orders"
import { expectValidActivityRow } from "./activity-row-contract"

const ADDRESS = {
  address_1: "Vankar society",
  city: "Bhuj",
  province: "Gujarat",
  postal_code: "370020",
  country_code: "in",
  phone: "9586757384",
}

function container(opts: { activityFails?: boolean } = {}) {
  const activities: any[] = []
  const warn = jest.fn()
  const services: Record<string, any> = {
    [ORDER_INVENTORY_MODULE]: {
      retrieveInventoryOrder: async () => ({
        id: "inv_order_1",
        total_price: 70000,
        metadata: {},
        shipping_address: null,
        orderlines: [{ id: "line_1", quantity: 10, price: 380 }],
      }),
      updateInventoryOrders: async () => undefined,
      createInventoryOrderActivities: async (a: any) => {
        if (opts.activityFails) throw new Error("db refused the row")
        activities.push(a)
      },
    },
    [FULLFILLED_ORDERS_MODULE]: {
      createInventoryShipments: async (row: any) => ({ id: "ishp_1", ...row }),
    },
    [ContainerRegistrationKeys.LINK]: { create: async () => undefined },
    [ContainerRegistrationKeys.QUERY]: {
      graph: jest.fn(async ({ entity }: any) => {
        if (entity === "inventory_orders") return { data: [] }
        return {
          data: [
            { from_location: true, to_location: false, stock_location: { id: "sloc_from", name: "Supplier", metadata: {}, address: ADDRESS } },
            { from_location: false, to_location: true, stock_location: { id: "sloc_to", name: "Dharamshala", metadata: {}, address: { ...ADDRESS, city: "Dharamshala", postal_code: "176215" } } },
          ],
        }
      }),
    },
    [Modules.EVENT_BUS]: { emit: async () => undefined },
    [ContainerRegistrationKeys.LOGGER]: { warn, info: jest.fn(), error: jest.fn() },
  }
  return { container: { resolve: (k: string) => services[k] } as any, activities, warn }
}

describe("carrier shipment creation writes a timeline row", () => {
  beforeEach(() => {
    createShipment.mockReset().mockResolvedValue({ awb: "7X118428138", tracking_url: "https://t/7X", label_url: "https://l.pdf" })
  })

  it("records shipment_created with the AWB and who booked it (none was ever written before)", async () => {
    const t = container()
    const out: any = await createInventoryOrderShipment(t.container, {
      orderId: "inv_order_1",
      // ₹70,000 declared: above the e-way bill threshold (#2705).
      ewayBill: "123456789012",
      carrier: "dtdc",
      weightGrams: 2600,
      actingEmail: "partner@x.com",
      actorType: "partner",
      partnerId: "partner_1",
    })
    expect(out.awb).toBe("7X118428138")
    expect(t.activities).toHaveLength(1)
    expect(t.activities[0]).toMatchObject({
      inventory_order_id: "inv_order_1",
      activity_type: "lifecycle_event",
      kind: "shipment_created",
      actor_type: "partner",
      actor_id: "partner@x.com",
      partner_id: "partner_1",
    })
    expect(t.activities[0].payload).toMatchObject({ shipment_id: "ishp_1", awb: "7X118428138", carrier: "dtdc" })
    expectValidActivityRow(t.activities[0])
  })

  it("a refused timeline row does not fail the booking, and the reason is logged", async () => {
    const t = container({ activityFails: true })
    const out: any = await createInventoryOrderShipment(t.container, { orderId: "inv_order_1", carrier: "dtdc", weightGrams: 2600, ewayBill: "123456789012" })
    expect(out.awb).toBe("7X118428138")
    expect(t.warn).toHaveBeenCalledWith(expect.stringContaining("shipment_created on inv_order_1 NOT recorded: db refused the row"))
  })
})
