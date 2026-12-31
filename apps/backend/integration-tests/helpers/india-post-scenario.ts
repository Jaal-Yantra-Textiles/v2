import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { createInventoryLevelsWorkflow } from "@medusajs/medusa/core-flows"

import { courierBookingsOf } from "../../src/lib/courier-booking/store"
import { ORDER_INVENTORY_MODULE } from "../../src/modules/inventory_orders"
import { PARTNER_MODULE } from "../../src/modules/partner"

export const PARCEL = { weight_grams: 800, dimensions_cm: { length: 30, breadth: 20, height: 5 } }

/** Partners, stock orders and parcels for the India Post specs. Invented people and places. */
export function indiaPostScenario(api: any, getContainer: () => any, admin: () => any) {
  const fail = (p: Promise<any>) => p.catch((e: any) => e.response)

  const partner = async (tag: string) => {
    const unique = `${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const email = `${unique}@jyt.test`
    const password = "supersecret"
    await api.post("/auth/partner/emailpass/register", { email, password })
    const l1 = await api.post("/auth/partner/emailpass", { email, password })
    const res = await api.post(
      "/partners",
      { name: `Partner ${unique}`, handle: unique, admin: { email, first_name: "T", last_name: "P" } },
      { headers: { Authorization: `Bearer ${l1.data.token}` } }
    )
    const l2 = await api.post("/auth/partner/emailpass", { email, password })
    return { id: res.data.partner.id as string, headers: { headers: { Authorization: `Bearer ${l2.data.token}` } } }
  }
  type Partner = Awaited<ReturnType<typeof partner>>

  const location = async (name: string, partnerId?: string) => {
    const container = getContainer()
    const loc = await (container.resolve(Modules.STOCK_LOCATION) as any).createStockLocations({
      name,
      address: {
        address_1: "1 Loom Lane",
        city: "Bhuj",
        province: "GJ",
        country_code: "IN",
        postal_code: "370020",
        phone: "9000000001",
      },
    })
    if (partnerId) {
      await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
        [PARTNER_MODULE]: { partner_id: partnerId },
        [Modules.STOCK_LOCATION]: { stock_location_id: loc.id },
      })
    }
    return loc.id as string
  }

  /** A started stock order this partner supplies. `buyer` = whose goods they are. */
  const order = async (who: Partner, buyer: "jyt" | "own" | string = "jyt") => {
    const container = getContainer()
    const item = await api.post("/admin/inventory-items", { title: "Test cloth" }, admin())
    const from = await location("Maker workshop", who.id)
    const to = await location("Destination")
    await createInventoryLevelsWorkflow(container).run({
      input: {
        inventory_levels: [
          { inventory_item_id: item.data.inventory_item.id, location_id: to, stocked_quantity: 0 },
        ],
      },
    })
    const res = await api.post(
      "/admin/inventory-orders",
      {
        order_lines: [{ inventory_item_id: item.data.inventory_item.id, quantity: 10, price: 5 }],
        quantity: 10,
        total_price: 50,
        status: "Pending",
        expected_delivery_date: new Date(Date.now() + 7 * 864e5).toISOString(),
        order_date: new Date().toISOString(),
        shipping_address: {
          first_name: "Asha",
          last_name: "Tester",
          address_1: "2 Hill Road",
          city: "Dharamshala",
          province: "HP",
          postal_code: "176215",
          country_code: "in",
          phone: "9000000002",
        },
        stock_location_id: to,
        to_stock_location_id: to,
        from_stock_location_id: from,
        is_sample: false,
      },
      admin()
    )
    const id = res.data.inventoryOrder.id as string
    await (container.resolve(ContainerRegistrationKeys.LINK) as any).create({
      [PARTNER_MODULE]: { partner_id: who.id },
      [ORDER_INVENTORY_MODULE]: { inventory_orders_id: id },
    })
    await (container.resolve(ORDER_INVENTORY_MODULE) as any).updateInventoryOrders({
      id,
      status: "Processing",
      buyer_partner_id: buyer === "jyt" ? null : buyer === "own" ? who.id : buyer,
    })
    return { id, from, to }
  }

  const send = (who: Partner, orderId: string, body: any = {}) =>
    fail(
      api.post(
        `/partners/inventory-orders/${orderId}/shipment`,
        { carrier: "india_post", ...PARCEL, ...body },
        who.headers
      )
    )
  const bookingOf = async (shipmentId: string) =>
    (await courierBookingsOf(getContainer(), [shipmentId])).get(shipmentId)!
  /** Wait for the background to finish with it. */
  const settled = async (shipmentId: string) => {
    for (let i = 0; i < 100; i++) {
      const b = await bookingOf(shipmentId)
      if (b && !["queued", "booking"].includes(b.status)) return b
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error("the booking never settled")
  }
  const seenByPartner = async (who: Partner, orderId: string, shipmentId: string) => {
    const { data } = await api.get(`/partners/inventory-orders/${orderId}`, who.headers)
    return { row: data.inventoryOrder.shipments.find((s: any) => s.id === shipmentId), raw: JSON.stringify(data) }
  }
  const confirm = (id: string, body: any = {}) => fail(api.post(`/admin/courier-bookings/${id}/confirm`, body, admin()))
  const cancel = (id: string) =>
    fail(api.post(`/admin/courier-bookings/${id}/cancel`, { reason: "changed plans" }, admin()))
  const balance = async (partnerId: string) => {
    const { rows } = await (getContainer().resolve(ContainerRegistrationKeys.PG_CONNECTION) as any).raw(
      `select kind, amount::float as amount from link_deposit_entry where partner_id = ? and source_ref like 'courier_booking%' order by created_at`,
      [partnerId]
    )
    return rows
  }
  const newNumber = () => `XX${Date.now().toString().slice(-9)}IN`

  return { fail, partner, location, order, send, bookingOf, settled, seenByPartner, confirm, cancel, balance, newNumber }
}

export type ScenarioPartner = Awaited<ReturnType<ReturnType<typeof indiaPostScenario>["partner"]>>
